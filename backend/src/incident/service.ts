import { EventEmitter } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  foldMarkers,
  MARKER_CATEGORIES,
  MARKER_LIMITS,
  type GeoPoint,
  type MarkerCategory,
  type MarkerKind,
} from '@cockpit/protocol';
import type {
  IncidentEvent,
  IncidentEventType,
  IncidentSnapshot,
  IncidentSummary,
  ParticipantInfo,
} from '@cockpit/protocol';
import type { BugFlags } from './flags.js';

export class IncidentError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

interface ParticipantRecord extends ParticipantInfo {
  key: string;
  connections: number;
  joinRequestId?: string;
}

interface IncidentRecord extends IncidentSummary {
  joinToken: string;
  reviewToken: string;
  participants: ParticipantRecord[];
  events: IncidentEvent[];
  seenClientMsgIds: Record<string, number>;
  /** Chat seq -> participants who have seen it. */
  receipts: Record<number, string[]>;
}

export interface ServiceOptions {
  flags: BugFlags;
  /** JSON file for persistence across restarts. Omit for memory only. */
  filePath?: string;
  now?: () => number;
}

const token = (bytes: number) => randomBytes(bytes).toString('base64url');
const NAME_MAX = 40;

export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') throw new IncidentError(400, 'name is required');
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) throw new IncidentError(400, 'name is required');
  if (name.length > NAME_MAX) throw new IncidentError(400, `name is longer than ${NAME_MAX} characters`);
  return name;
}

function cleanPoint(p: unknown): GeoPoint {
  const o = p as Partial<GeoPoint> | undefined;
  if (!o || typeof o.latitude !== 'number' || typeof o.longitude !== 'number') {
    throw new IncidentError(400, 'location {latitude, longitude} is required');
  }
  if (Math.abs(o.latitude) > 90 || Math.abs(o.longitude) > 180) throw new IncidentError(400, 'location out of range');
  return { latitude: o.latitude, longitude: o.longitude };
}

/**
 * Owns incidents, participants and the ordered event log.
 * Emits `event` (incidentId, IncidentEvent) after every append and `closed` (incidentId) when an incident ends.
 */
export class IncidentService extends EventEmitter {
  private incidents = new Map<string, IncidentRecord>();
  private flags: BugFlags;
  private now: () => number;
  private filePath?: string;

  constructor(opts: ServiceOptions) {
    super();
    this.flags = opts.flags;
    this.now = opts.now ?? Date.now;
    this.filePath = opts.filePath;
    this.load();
  }

  /* ----------------------------- lifecycle ----------------------------- */

  create(input: { name: unknown; ownerName: unknown; location: unknown }) {
    const name = cleanName(input.name);
    const ownerName = cleanName(input.ownerName);
    const location = cleanPoint(input.location);
    const id = `inc_${randomBytes(6).toString('hex')}`;
    const t = this.now();
    const rec: IncidentRecord = {
      id,
      name,
      status: 'active',
      location,
      startedAt: t,
      endedAt: null,
      joinToken: token(24), // 192 bits
      reviewToken: token(24),
      participants: [],
      events: [],
      seenClientMsgIds: {},
      receipts: {},
    };
    this.incidents.set(id, rec);
    this.append(id, 'incident.started', null, { name, location });
    const owner = this.addParticipant(rec, ownerName, true);
    this.persist();
    return { incident: this.summary(rec), joinToken: rec.joinToken, reviewToken: rec.reviewToken, participant: this.credentials(owner) };
  }

  /** Public preview for the join page. Requires the join token, reveals nothing else. */
  preview(id: string, joinToken: string | undefined) {
    const rec = this.mustGet(id);
    if (!this.joinTokenOk(rec, joinToken)) throw new IncidentError(403, 'invalid access link');
    return { id: rec.id, name: rec.name, status: rec.status };
  }

  join(id: string, input: { token?: string; name: unknown; requestId?: string }) {
    const rec = this.mustGet(id);
    if (!this.joinTokenOk(rec, input.token)) throw new IncidentError(403, 'invalid access link');
    if (rec.status === 'ended' && !this.flags.has('stale-join-token')) throw new IncidentError(410, 'incident has ended');
    const name = cleanName(input.name);
    // Idempotency: a repeated request with the same requestId returns the same participant.
    if (input.requestId && !this.flags.has('join-double')) {
      const existing = rec.participants.find((p) => p.joinRequestId === input.requestId);
      if (existing) return { incident: this.summary(rec), participant: this.credentials(existing), duplicate: true };
    }
    const p = this.addParticipant(rec, name, false, input.requestId);
    this.persist();
    return { incident: this.summary(rec), participant: this.credentials(p), duplicate: false };
  }

  leave(id: string, participantId: string) {
    const rec = this.mustGet(id);
    const p = this.participant(rec, participantId);
    if (p.leftAt !== null) return;
    this.assertWritable(rec);
    p.leftAt = this.now();
    p.connected = false;
    this.append(id, 'participant.left', p);
    this.persist();
  }

  end(id: string, participantId: string) {
    const rec = this.mustGet(id);
    const p = this.participant(rec, participantId);
    if (!p.isOwner) throw new IncidentError(403, 'only the incident owner can end it');
    if (rec.status === 'ended') return this.summary(rec);
    if (this.flags.has('end-noop')) return this.summary(rec); // BUG: reports success, nothing happens
    rec.status = 'ended';
    rec.endedAt = this.now();
    // Seal: a fingerprint of the whole record up to this point. Anyone can recompute it to show nothing changed.
    const seal = createHash('sha256').update(JSON.stringify(rec.events)).digest('hex');
    this.append(id, 'incident.ended', p, { seal, sealedEvents: rec.events.length }, { allowClosed: true });
    this.persist();
    this.emit('closed', id);
    return this.summary(rec);
  }

  /* ----------------------------- presence ------------------------------ */

  connectionOpened(id: string, participantId: string) {
    const rec = this.mustGet(id);
    const p = this.participant(rec, participantId);
    p.connections += 1;
    p.lastSeenAt = this.now();
    if (p.connections === 1 && !p.connected && rec.status === 'active') {
      p.connected = true;
      this.append(id, 'participant.connected', p);
    }
  }

  connectionClosed(id: string, participantId: string) {
    const rec = this.incidents.get(id);
    const p = rec?.participants.find((x) => x.id === participantId);
    if (!rec || !p) return;
    p.connections = Math.max(0, p.connections - 1);
    p.lastSeenAt = this.now();
    if (p.connections === 0 && p.connected && rec.status === 'active') {
      p.connected = false;
      this.append(id, 'participant.disconnected', p);
    }
  }

  /* ------------------------------- events ------------------------------ */

  /**
   * Append to the ordered record. Writes after the incident ended are rejected (FR-5.3).
   * `clientMsgId` makes retries idempotent: the original event is returned unchanged.
   */
  record(
    id: string,
    type: IncidentEventType,
    participantId: string,
    data: Record<string, unknown> = {},
    opts: { clientMsgId?: string; to?: string[] } = {},
  ): IncidentEvent {
    const rec = this.mustGet(id);
    const p = this.participant(rec, participantId);
    this.assertWritable(rec);
    if (p.leftAt !== null) throw new IncidentError(403, 'participant has left the incident');
    if (opts.clientMsgId && !this.flags.has('retry-duplicates')) {
      const seq = rec.seenClientMsgIds[`${p.id}:${opts.clientMsgId}`];
      if (seq !== undefined) return rec.events.find((e) => e.seq === seq)!;
    }
    const ev = this.append(id, type, p, data, { to: opts.to });
    if (opts.clientMsgId) rec.seenClientMsgIds[`${p.id}:${opts.clientMsgId}`] = ev.seq;
    this.persist();
    return ev;
  }

  /** The owner moves the incident itself (the fire spreads, the command post relocates). FR-2.4. */
  moveIncident(id: string, participantId: string, point: unknown, clientMsgId?: string): IncidentEvent {
    const loc = cleanPoint(point);
    const rec = this.mustGet(id);
    const p = this.participant(rec, participantId);
    if (!p.isOwner) throw new IncidentError(403, 'only the incident owner can move the incident');
    this.assertWritable(rec);
    const from = rec.location;
    rec.location = { ...loc };
    return this.record(id, 'incident.moved', participantId, { ...loc, from }, { clientMsgId });
  }

  /** A participant reports where they are. Recorded in the log so movement can be reviewed (FR-5.2). */
  setLocation(id: string, participantId: string, point: unknown, clientMsgId?: string): IncidentEvent {
    const loc = cleanPoint(point);
    const rec = this.mustGet(id);
    const p = this.participant(rec, participantId);
    const ev = this.record(id, 'participant.location', participantId, { ...loc }, { clientMsgId });
    p.location = { ...loc, updatedAt: ev.ts };
    return ev;
  }


  /* --------------------------- marks, chat, requests -------------------------- */

  addMarker(id: string, pid: string, input: Record<string, unknown>, clientMsgId?: string): IncidentEvent {
    const kind = input.kind as MarkerKind;
    if (!['point', 'line', 'area'].includes(kind)) throw new IncidentError(400, 'kind must be point, line or area');
    const category = input.category as MarkerCategory;
    if (!MARKER_CATEGORIES.includes(category)) throw new IncidentError(400, 'unknown category');
    const label = this.cleanText(input.label, MARKER_LIMITS.label, 'label', true);
    const points = this.cleanPoints(kind, input.points);
    const data: Record<string, unknown> = { markerId: `m_${randomBytes(5).toString('hex')}`, kind, category, label, points };
    if (typeof input.droneId === 'string') data.droneId = input.droneId.slice(0, 40);
    if (input.image !== undefined) {
      const img = String(input.image);
      if (!/^data:image\/(png|jpe?g|webp|gif);base64,/.test(img)) throw new IncidentError(400, 'image must be a png, jpeg, webp or gif');
      if (img.length > MARKER_LIMITS.imageBytes) throw new IncidentError(413, 'image is too large (limit 400 KB)');
      data.image = img;
    }
    return this.record(id, 'marker.added', pid, data, { clientMsgId });
  }

  updateMarker(id: string, pid: string, input: Record<string, unknown>, clientMsgId?: string): IncidentEvent {
    const rec = this.mustGet(id);
    const m = foldMarkers(rec.events).find((x) => x.id === input.markerId);
    if (!m) throw new IncidentError(404, 'mark not found (it may have been removed)');
    const data: Record<string, unknown> = { markerId: m.id };
    if (input.label !== undefined) data.label = this.cleanText(input.label, MARKER_LIMITS.label, 'label', true);
    if (input.points !== undefined) data.points = this.cleanPoints(m.kind, input.points);
    if (Object.keys(data).length === 1) throw new IncidentError(400, 'nothing to change');
    return this.record(id, 'marker.updated', pid, data, { clientMsgId });
  }

  removeMarker(id: string, pid: string, markerId: unknown, clientMsgId?: string): IncidentEvent {
    const rec = this.mustGet(id);
    if (!foldMarkers(rec.events).some((x) => x.id === markerId)) throw new IncidentError(404, 'mark not found (it may already be removed)');
    return this.record(id, 'marker.removed', pid, { markerId }, { clientMsgId });
  }

  chat(id: string, pid: string, input: Record<string, unknown>, clientMsgId?: string): IncidentEvent {
    const rec = this.mustGet(id);
    const text = this.cleanText(input.text, MARKER_LIMITS.text, 'message', true);
    const urgent = input.urgent === true;
    let to: string[] | undefined;
    let toNames: string[] | undefined;
    if (Array.isArray(input.to) && input.to.length > 0) {
      const ids = [...new Set(input.to.map(String))].filter((x) => x !== pid);
      const people = ids.map((x) => rec.participants.find((p) => p.id === x));
      if (people.length === 0 || people.some((p) => !p)) throw new IncidentError(400, 'unknown recipient');
      to = ids;
      toNames = people.map((p) => p!.name);
    }
    const data = { text, urgent, scope: to ? 'direct' : 'all', ...(toNames ? { toNames } : {}) };
    // Injected defect: a direct message is still sent to the whole room.
    return this.record(id, 'chat.message', pid, data, { clientMsgId, to: this.flags.has('chat-leak') ? undefined : to });
  }

  droneRequest(id: string, pid: string, input: Record<string, unknown>, clientMsgId?: string): IncidentEvent {
    const kind = input.kind === 'follow' ? 'follow' : 'look';
    const text = this.cleanText(input.text, MARKER_LIMITS.text, 'request', true);
    const data: Record<string, unknown> = { kind, text };
    if (input.point !== undefined) data.point = cleanPoint(input.point);
    if (typeof input.droneId === 'string') data.droneId = input.droneId.slice(0, 40);
    return this.record(id, 'drone.request', pid, data, { clientMsgId });
  }

  /** A participant saw message `seq`. Tells the sender, who can then show "seen by N". */
  receipt(id: string, pid: string, seq: unknown): void {
    const rec = this.mustGet(id);
    const ev = rec.events.find((e) => e.seq === seq);
    if (!ev || ev.type !== 'chat.message' || ev.actorId === pid || !this.canSee(ev, pid)) return;
    const list = (rec.receipts[ev.seq] ??= []);
    if (list.includes(pid)) return;
    list.push(pid);
    this.emit('receipt', id, { seq: ev.seq, by: pid, senderId: ev.actorId });
  }

  private receiptsFor(rec: IncidentRecord, viewerId: string): Record<number, string[]> {
    const out: Record<number, string[]> = {};
    for (const e of rec.events) if (e.actorId === viewerId && rec.receipts[e.seq]) out[e.seq] = rec.receipts[e.seq];
    return out;
  }

  private cleanText(raw: unknown, max: number, what: string, required: boolean): string {
    const t = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
    if (!t && required) throw new IncidentError(400, `${what} is required`);
    if (t.length > max) throw new IncidentError(400, `${what} is longer than ${max} characters`);
    return t;
  }

  private cleanPoints(kind: MarkerKind, raw: unknown): GeoPoint[] {
    if (!Array.isArray(raw)) throw new IncidentError(400, 'points are required');
    const need = { point: [1, 1], line: [2, MARKER_LIMITS.maxPoints], area: [3, MARKER_LIMITS.maxPoints] }[kind];
    if (raw.length < need[0] || raw.length > need[1]) {
      throw new IncidentError(400, kind === 'point' ? 'a point needs exactly 1 location' : `a ${kind} needs ${need[0]} to ${need[1]} locations`);
    }
    return raw.map((p) => cleanPoint(p));
  }

  /** Same system event into every active incident (the simulator is shared by all of them). */
  recordSystemAll(type: IncidentEventType, data: Record<string, unknown>): void {
    // Only incidents somebody is actually connected to: an abandoned one would otherwise grow forever.
    for (const id of this.listActiveIds()) {
      const rec = this.incidents.get(id);
      if (rec && rec.participants.some((p) => p.connected)) this.recordSystem(id, type, data);
    }
  }

  /** Event from a non-human source (simulator, freshness monitor). */
  recordSystem(id: string, type: IncidentEventType, data: Record<string, unknown>): IncidentEvent | null {
    const rec = this.incidents.get(id);
    if (!rec || rec.status !== 'active') return null;
    return this.append(id, type, null, data);
  }

  /* ------------------------------ queries ------------------------------ */

  /** `all`: the full record including private messages. Only for the review link held by the owner. */
  snapshot(id: string, viewerId: string | null, lastSeq = 0, opts: { all?: boolean } = {}): IncidentSnapshot {
    const rec = this.mustGet(id);
    let visible = rec.events.filter((e) => e.seq > lastSeq && (opts.all || this.canSee(e, viewerId)));
    if (opts.all && this.flags.has('record-drops-events')) {
      visible = visible.filter((e) => e.type !== 'participant.disconnected' && e.type !== 'freshness.changed'); // BUG: history is incomplete
    }
    return {
      incident: this.summary(rec),
      participants: rec.participants.map((p) => this.publicParticipant(p)),
      receipts: viewerId ? this.receiptsFor(rec, viewerId) : undefined,
      events: this.flags.has('no-backlog') && lastSeq === 0 ? [] : visible,
      lastSeq: rec.events.length ? rec.events[rec.events.length - 1].seq : 0,
      serverTime: this.now(),
    };
  }

  canSee(e: IncidentEvent, viewerId: string | null): boolean {
    if (!e.to) return true;
    return viewerId !== null && (e.actorId === viewerId || e.to.includes(viewerId));
  }

  listActiveIds(): string[] {
    return [...this.incidents.values()].filter((r) => r.status === 'active').map((r) => r.id);
  }

  /* ------------------------------- access ------------------------------ */

  /** Resolve a participant from their secret key. */
  authenticate(id: string, participantKey: string | undefined): ParticipantInfo | null {
    const rec = this.incidents.get(id);
    if (!rec || !participantKey) return null;
    const p = rec.participants.find((x) => x.key === participantKey);
    return p ? this.publicParticipant(p) : null;
  }

  isReviewToken(id: string, key: string | undefined): boolean {
    const rec = this.incidents.get(id);
    return !!rec && !!key && key === rec.reviewToken;
  }

  reviewAllowed(id: string, key: string | undefined): boolean {
    const rec = this.incidents.get(id);
    if (this.flags.has('record-open')) return !!rec; // BUG: no token needed
    if (!rec || !key) return false;
    return key === rec.reviewToken || rec.participants.some((p) => p.key === key);
  }

  isActive(id: string): boolean {
    return this.incidents.get(id)?.status === 'active';
  }

  /* ------------------------------ internals ---------------------------- */

  private joinTokenOk(rec: IncidentRecord, t: string | undefined): boolean {
    return typeof t === 'string' && t.length > 0 && t === rec.joinToken;
  }

  private mustGet(id: string): IncidentRecord {
    const rec = this.incidents.get(id);
    if (!rec) throw new IncidentError(404, 'incident not found');
    return rec;
  }

  private participant(rec: IncidentRecord, participantId: string): ParticipantRecord {
    const p = rec.participants.find((x) => x.id === participantId);
    if (!p) throw new IncidentError(404, 'participant not found');
    return p;
  }

  private assertWritable(rec: IncidentRecord) {
    if (rec.status === 'ended' && !this.flags.has('closed-writable')) {
      throw new IncidentError(409, 'incident has ended; the record is read-only');
    }
  }

  private addParticipant(rec: IncidentRecord, name: string, isOwner: boolean, joinRequestId?: string): ParticipantRecord {
    const t = this.now();
    const p: ParticipantRecord = {
      id: `p_${randomBytes(5).toString('hex')}`,
      key: token(24),
      name,
      isOwner,
      joinedAt: t,
      leftAt: null,
      connected: false,
      lastSeenAt: t,
      location: null,
      connections: 0,
      joinRequestId,
    };
    rec.participants.push(p);
    this.append(rec.id, 'participant.joined', p, { isOwner });
    return p;
  }

  private append(
    id: string,
    type: IncidentEventType,
    actor: Pick<ParticipantInfo, 'id' | 'name'> | null,
    data: Record<string, unknown> = {},
    opts: { to?: string[]; allowClosed?: boolean } = {},
  ): IncidentEvent {
    const rec = this.mustGet(id);
    let seq = rec.events.length + 1;
    let ts = this.now();
    if (this.flags.has('event-order') && seq % 4 === 0 && rec.events.length) {
      ts = rec.events[rec.events.length - 1].ts - 5000; // BUG: timestamp jumps backwards
    }
    let who = actor;
    if (this.flags.has('wrong-actor') && actor && type === 'chat.message' && rec.participants.length > 1) {
      who = rec.participants.find((p) => p.id !== actor.id) ?? actor; // BUG: attributed to someone else
    }
    const ev: IncidentEvent = {
      seq,
      ts,
      type,
      actorId: who?.id ?? null,
      actorName: who?.name ?? null,
      data,
      ...(opts.to ? { to: opts.to } : {}),
    };
    rec.events.push(ev);
    this.persistSoon();
    this.emit('event', id, ev);
    return ev;
  }

  private credentials(p: ParticipantRecord) {
    return { id: p.id, name: p.name, isOwner: p.isOwner, key: p.key };
  }

  private publicParticipant(p: ParticipantRecord): ParticipantInfo {
    const { key: _k, connections: _c, joinRequestId: _j, ...pub } = p;
    return pub;
  }

  private summary(rec: IncidentRecord): IncidentSummary {
    return { id: rec.id, name: rec.name, status: rec.status, location: rec.location, startedAt: rec.startedAt, endedAt: rec.endedAt };
  }

  /* ----------------------------- persistence --------------------------- */

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Every appended event is saved shortly after, so a restart cannot lose events clients already saw. */
  private persistSoon() {
    if (!this.filePath || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persist();
    }, 100);
  }

  /** Save now (used by tests and shutdown). */
  flush() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.persist();
  }

  private persist() {
    if (!this.filePath) return;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      writeFileSync(this.filePath, JSON.stringify([...this.incidents.values()]));
    } catch (e) {
      console.warn('[incident] could not persist:', (e as Error).message);
    }
  }

  private load() {
    if (!this.filePath || !existsSync(this.filePath)) return;
    try {
      const list = JSON.parse(readFileSync(this.filePath, 'utf8')) as IncidentRecord[];
      for (const r of list) {
        for (const p of r.participants) {
          p.connections = 0;
          p.connected = false; // nobody is connected after a restart
        }
        r.receipts ??= {};
        this.incidents.set(r.id, r);
      }
    } catch (e) {
      console.warn('[incident] could not load saved incidents:', (e as Error).message);
    }
  }
}
