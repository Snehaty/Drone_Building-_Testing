import { foldMarkers, type IncidentEvent, type Marker } from '@cockpit/protocol';

export interface ReplayParticipant {
  id: string;
  name: string;
  isOwner: boolean;
  joinedAt: number;
  leftAt: number | null;
  connected: boolean;
  location: { latitude: number; longitude: number; at: number } | null;
}

export interface ReplayDrone {
  id: string;
  latitude: number;
  longitude: number;
  height: number;
  status?: string;
  link?: string;
}

export interface ReplayState {
  /** Time of the last event included. */
  ts: number;
  seq: number;
  participants: ReplayParticipant[];
  markers: Marker[];
  drones: ReplayDrone[];
  ended: boolean;
}

/** What the incident looked like after event `upToSeq` (inclusive). Pure: the whole review is built on this. */
export function stateAt(events: IncidentEvent[], upToSeq: number): ReplayState {
  const people = new Map<string, ReplayParticipant>();
  const drones = new Map<string, ReplayDrone>();
  const used: IncidentEvent[] = [];
  let ended = false;
  let ts = events[0]?.ts ?? 0;
  let seq = 0;
  for (const e of events) {
    if (e.seq > upToSeq) break;
    used.push(e);
    ts = e.ts;
    seq = e.seq;
    const id = e.actorId;
    const p = id ? people.get(id) : undefined;
    switch (e.type) {
      case 'participant.joined':
        if (id && !p) people.set(id, { id, name: e.actorName ?? 'Unknown', isOwner: Boolean(e.data.isOwner), joinedAt: e.ts, leftAt: null, connected: false, location: null });
        break;
      case 'participant.left':
        if (p) { p.leftAt = e.ts; p.connected = false; }
        break;
      case 'participant.connected':
        if (p) p.connected = true;
        break;
      case 'participant.disconnected':
        if (p) p.connected = false;
        break;
      case 'participant.location':
        if (p) p.location = { latitude: Number(e.data.latitude), longitude: Number(e.data.longitude), at: e.ts };
        break;
      case 'drone.position': {
        const d = String(e.data.deviceId);
        drones.set(d, { ...(drones.get(d) ?? { id: d, latitude: 0, longitude: 0, height: 0 }), latitude: Number(e.data.latitude), longitude: Number(e.data.longitude), height: Number(e.data.height ?? 0) });
        break;
      }
      case 'drone.status': {
        const d = String(e.data.deviceId);
        drones.set(d, { ...(drones.get(d) ?? { id: d, latitude: NaN, longitude: NaN, height: 0 }), status: String(e.data.to) });
        break;
      }
      case 'freshness.changed': {
        const d = String(e.data.deviceId);
        drones.set(d, { ...(drones.get(d) ?? { id: d, latitude: NaN, longitude: NaN, height: 0 }), link: String(e.data.to) });
        break;
      }
      case 'incident.ended':
        ended = true;
        break;
    }
  }
  return { ts, seq, participants: [...people.values()], markers: foldMarkers(used), drones: [...drones.values()].filter((d) => Number.isFinite(d.latitude)), ended };
}

export type Knowledge = 'present' | 'offline' | 'joined-later' | 'left-before' | 'not-addressed' | 'addressed';

export interface WhoKnew {
  id: string;
  name: string;
  state: Knowledge;
  /** When they could first have seen it, if later than the event itself. */
  at?: number;
}

/**
 * Who could have known about event `seq` when it happened:
 * connected at that moment = saw it live; offline = saw it when they reconnected; not yet joined = got it from the catch-up.
 * For a private message only the people it was addressed to (and the sender).
 */
export function whoKnew(events: IncidentEvent[], seq: number): WhoKnew[] {
  const ev = events.find((e) => e.seq === seq);
  if (!ev) return [];
  const at = stateAt(events, seq);
  const final = stateAt(events, events[events.length - 1]?.seq ?? 0);
  const later = new Map(final.participants.map((p) => [p.id, p]));
  const out: WhoKnew[] = [];
  const everyone = new Map<string, string>();
  for (const p of final.participants) everyone.set(p.id, p.name);
  for (const [id, name] of everyone) {
    if (ev.to) {
      out.push({ id, name, state: ev.actorId === id || ev.to.includes(id) ? 'addressed' : 'not-addressed' });
      continue;
    }
    const now = at.participants.find((p) => p.id === id);
    if (!now) out.push({ id, name, state: 'joined-later', at: later.get(id)?.joinedAt });
    else if (now.leftAt !== null) out.push({ id, name, state: 'left-before' });
    else if (!now.connected) out.push({ id, name, state: 'offline' });
    else out.push({ id, name, state: 'present' });
  }
  return out;
}

export type Category = 'people' | 'drones' | 'marks' | 'messages' | 'system' | 'movement';

export function categoryOf(e: IncidentEvent): Category {
  if (e.type === 'participant.location' || e.type === 'drone.position') return 'movement';
  if (e.type.startsWith('participant.')) return 'people';
  if (e.type.startsWith('drone.') && e.type !== 'drone.request') return 'drones';
  if (e.type === 'freshness.changed') return 'drones';
  if (e.type.startsWith('marker.')) return 'marks';
  if (e.type === 'chat.message' || e.type === 'drone.request') return 'messages';
  return 'system';
}

/** The handful of moments a reviewer most likely wants (6.8): start/end, hazards, no-go changes, urgent orders, warnings, outages. */
export function keyMoments(events: IncidentEvent[]): IncidentEvent[] {
  return events.filter((e) => {
    switch (e.type) {
      case 'incident.started':
      case 'incident.ended':
      case 'drone.alert':
      case 'drone.request':
        return true;
      case 'marker.added':
        return ['hazard', 'sighting', 'no-go', 'staging'].includes(String(e.data.category));
      case 'marker.updated':
        return true;
      case 'chat.message':
        return e.data.urgent === true;
      case 'freshness.changed':
        return e.data.to === 'stale' || e.data.to === 'disconnected';
      case 'participant.left':
        return true;
      default:
        return false;
    }
  });
}

export function stats(events: IncidentEvent[]) {
  const start = events.find((e) => e.type === 'incident.started')?.ts ?? events[0]?.ts ?? 0;
  const end = events.find((e) => e.type === 'incident.ended')?.ts ?? null;
  const counts: Record<Category, number> = { people: 0, drones: 0, marks: 0, messages: 0, system: 0, movement: 0 };
  for (const e of events) counts[categoryOf(e)]++;
  const last = events[events.length - 1]?.ts ?? start;
  return { start, end, durationMs: (end ?? last) - start, counts, total: events.length };
}

/** Recompute the seal over the record and compare with the one written when the incident ended. */
export async function verifySeal(events: IncidentEvent[]): Promise<'ok' | 'mismatch' | 'partial' | 'none'> {
  const ended = events.find((e) => e.type === 'incident.ended');
  if (!ended || typeof ended.data.seal !== 'string') return 'none';
  const before = events.filter((e) => e.seq < ended.seq);
  if (before.length !== ended.data.sealedEvents) return 'partial'; // we were given only part of the record
  const bytes = new TextEncoder().encode(JSON.stringify(before));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex === ended.data.seal ? 'ok' : 'mismatch';
}

/** Warnings about the record itself: out-of-order seq or time. Shown to the reviewer, never hidden. */
export function integrityIssues(events: IncidentEvent[]): string[] {
  const issues: string[] = [];
  for (let i = 0; i < events.length; i++) {
    if (events[i].seq !== i + 1) issues.push(`Event numbering has a gap or repeat at position ${i + 1} (seq ${events[i].seq}).`);
    if (i > 0 && events[i].ts < events[i - 1].ts) issues.push(`Event ${events[i].seq} is stamped earlier than the one before it.`);
  }
  return issues.slice(0, 10);
}
