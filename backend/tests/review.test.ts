import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEVICES_TOPIC } from '@cockpit/protocol';
import { BugFlags } from '../src/incident/flags';
import { DroneRelay } from '../src/incident/drones';
import { IncidentService } from '../src/incident/service';

let t = 5_000_000;
const clock = () => t;
let flags: BugFlags, svc: IncidentService, relay: DroneRelay;
let id: string, reviewToken: string, owner: string, ravi: string, meena: string;
const P = (latitude: number, longitude: number) => ({ latitude, longitude });

beforeEach(() => {
  t = 5_000_000;
  flags = new BugFlags();
  svc = new IncidentService({ flags, now: clock });
  relay = new DroneRelay(svc, flags, clock);
  const c = svc.create({ name: 'Fire', ownerName: 'Asha', location: P(1, 2) });
  id = c.incident.id; reviewToken = c.reviewToken; owner = c.participant.id;
  svc.connectionOpened(id, owner); // somebody is watching: drone events are only recorded for watched incidents
  const j = (n: string) => svc.join(id, { token: c.joinToken, name: n }).participant.id;
  ravi = j('Ravi'); meena = j('Meena');
});

describe('closed record', () => {
  it('is sealed: the end event carries a fingerprint anyone can recompute', () => {
    svc.chat(id, owner, { text: 'hello' });
    svc.end(id, owner);
    const all = svc.snapshot(id, null, 0, { all: true }).events;
    const ended = all.at(-1)!;
    expect(ended.type).toBe('incident.ended');
    const before = all.slice(0, -1);
    expect(ended.data.sealedEvents).toBe(before.length);
    expect(ended.data.seal).toBe(createHash('sha256').update(JSON.stringify(before)).digest('hex'));
  });

  it('seq is gap-free and timestamps never go backwards on a healthy build', () => {
    for (let i = 0; i < 6; i++) { t += 1000; svc.chat(id, owner, { text: `m${i}` }); }
    svc.end(id, owner);
    const ev = svc.snapshot(id, null, 0, { all: true }).events;
    expect(ev.map((e) => e.seq)).toEqual(ev.map((_, i) => i + 1));
    for (let i = 1; i < ev.length; i++) expect(ev[i].ts).toBeGreaterThanOrEqual(ev[i - 1].ts);
  });

  it('the review link sees private messages; a participant sees only what was meant for them', () => {
    svc.chat(id, owner, { text: 'just Ravi', to: [ravi] });
    const has = (viewer: string | null, all = false) => svc.snapshot(id, viewer, 0, { all }).events.some((e) => e.type === 'chat.message');
    expect(has(meena)).toBe(false);
    expect(has(ravi)).toBe(true);
    expect(has(null, true)).toBe(true);
    expect(svc.isReviewToken(id, reviewToken)).toBe(true);
    expect(svc.isReviewToken(id, 'nope')).toBe(false);
  });

  it('only a participant key or the review token may read the record', () => {
    expect(svc.reviewAllowed(id, reviewToken)).toBe(true);
    expect(svc.reviewAllowed(id, undefined)).toBe(false);
    expect(svc.reviewAllowed(id, 'guess')).toBe(false);
  });
});

describe('injected defects', () => {
  it('record-open lets anyone read it', () => {
    flags.set(['record-open']);
    expect(svc.reviewAllowed(id, undefined)).toBe(true);
  });
  it('record-drops-events leaves disconnects out of the review record', () => {
    svc.connectionOpened(id, ravi); svc.connectionClosed(id, ravi);
    const types = (all: boolean) => svc.snapshot(id, owner, 0, { all }).events.map((e) => e.type);
    expect(types(true)).toContain('participant.disconnected');
    flags.set(['record-drops-events']);
    expect(types(true)).not.toContain('participant.disconnected');
  });
});

describe('drone track for the replay', () => {
  const T = (a: string) => `flytbase/drone-1/telemetry/${a}`;
  beforeEach(() => { relay.setSimConnected(true); relay.ingest(DEVICES_TOPIC, [{ id: 'drone-1', type: 'drone', name: 'Drone 1' }]); });
  const track = () => svc.snapshot(id, null, 0, { all: true }).events.filter((e) => e.type === 'drone.position');

  it('logs one point per 5 s while moving, not every update', () => {
    for (let i = 0; i < 40; i++) { t += 500; relay.ingest(T('global_position'), { position: { latitude: 1 + i * 0.001, longitude: 2, height: 30 } }); }
    expect(track().length).toBeGreaterThanOrEqual(3);
    expect(track().length).toBeLessThanOrEqual(5); // 20 s of motion
  });

  it('a parked drone is logged rarely', () => {
    for (let i = 0; i < 40; i++) { t += 500; relay.ingest(T('global_position'), { position: { latitude: 1, longitude: 2, height: 0 } }); }
    expect(track().length).toBeLessThanOrEqual(2);
  });
});
