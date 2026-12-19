import { describe, expect, it } from 'vitest';
import type { IncidentEvent } from '@cockpit/protocol';
import { integrityIssues, keyMoments, stateAt, verifySeal, whoKnew } from './replay';

let seq = 0;
const ev = (type: IncidentEvent['type'], actor: string | null, ts: number, data: Record<string, unknown> = {}, extra: Partial<IncidentEvent> = {}): IncidentEvent => ({
  seq: ++seq, ts, type, actorId: actor, actorName: actor ? actor.toUpperCase() : null, data, ...extra,
});

const log = (): IncidentEvent[] => {
  seq = 0;
  return [
    ev('incident.started', null, 1000, { name: 'F' }),
    ev('participant.joined', 'a', 1000, { isOwner: true }),
    ev('participant.connected', 'a', 1001),
    ev('participant.joined', 'r', 2000),
    ev('participant.connected', 'r', 2001),
    ev('participant.location', 'r', 2500, { latitude: 5, longitude: 6 }),
    ev('marker.added', 'r', 3000, { markerId: 'm1', kind: 'point', category: 'sighting', label: 'Person on roof', points: [{ latitude: 5, longitude: 6 }] }),
    ev('participant.disconnected', 'r', 4000),
    ev('chat.message', 'a', 4500, { text: 'pull back', urgent: true, scope: 'all' }),
    ev('participant.joined', 'm', 5000),
    ev('participant.connected', 'm', 5001),
    ev('drone.position', null, 5200, { deviceId: 'drone-1', latitude: 1, longitude: 2, height: 30 }),
    ev('marker.removed', 'a', 6000, { markerId: 'm1' }),
  ];
};

describe('stateAt', () => {
  it('reconstructs who was where and what was marked at any point', () => {
    const e = log();
    const s = stateAt(e, 7); // after the roof sighting
    expect(s.participants.map((p) => p.name)).toEqual(['A', 'R']);
    expect(s.participants.find((p) => p.id === 'r')!.location).toMatchObject({ latitude: 5, longitude: 6 });
    expect(s.markers.map((m) => m.label)).toEqual(['Person on roof']);
    expect(stateAt(e, 8).participants.find((p) => p.id === 'r')!.connected).toBe(false);
    expect(stateAt(e, 99).markers).toHaveLength(0); // removed later
  });
  it('shows drones only once they have a position', () => {
    const e = log();
    expect(stateAt(e, 11).drones).toHaveLength(0);
    expect(stateAt(e, 12).drones[0]).toMatchObject({ id: 'drone-1', latitude: 1 });
  });
});

describe('whoKnew (6.8: who knew what, and when)', () => {
  it('splits people into saw it live, was offline, joined later', () => {
    const e = log();
    const roof = e.find((x) => x.type === 'marker.added')!.seq;
    const urgent = e.find((x) => x.type === 'chat.message')!.seq;
    const by = (s: number) => Object.fromEntries(whoKnew(e, s).map((w) => [w.name, w.state]));
    expect(by(roof)).toMatchObject({ A: 'present', R: 'present', M: 'joined-later' });
    expect(by(urgent)).toMatchObject({ A: 'present', R: 'offline', M: 'joined-later' });
    expect(whoKnew(e, urgent).find((w) => w.name === 'M')!.at).toBe(5000);
  });
  it('a private message was known only to its recipients', () => {
    const e = log();
    e.push(ev('chat.message', 'a', 7000, { text: 'x', scope: 'direct' }, { to: ['r'] }));
    const w = Object.fromEntries(whoKnew(e, e.at(-1)!.seq).map((x) => [x.name, x.state]));
    expect(w).toMatchObject({ A: 'addressed', R: 'addressed', M: 'not-addressed' });
  });
});

describe('keyMoments and integrity', () => {
  it('picks the moments a reviewer cares about and skips movement noise', () => {
    const types = keyMoments(log()).map((e) => e.type);
    expect(types).toContain('marker.added');
    expect(types).toContain('chat.message');
    expect(types).not.toContain('participant.location');
    expect(types).not.toContain('drone.position');
  });
  it('flags a record whose numbering or timestamps are wrong', () => {
    expect(integrityIssues(log())).toEqual([]);
    const bad = log();
    bad[5] = { ...bad[5], ts: 1 };
    expect(integrityIssues(bad).join(' ')).toMatch(/earlier/);
    bad[7] = { ...bad[7], seq: 99 };
    expect(integrityIssues(bad).join(' ')).toMatch(/numbering/);
  });
});

describe('verifySeal', () => {
  it('accepts an untouched record and rejects an edited one', async () => {
    const before = log();
    const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(before))))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const full = [...before, { seq: before.length + 1, ts: 9000, type: 'incident.ended', actorId: 'a', actorName: 'A', data: { seal: hex, sealedEvents: before.length } } as IncidentEvent];
    expect(await verifySeal(full)).toBe('ok');
    const edited = full.map((e) => (e.seq === 9 ? { ...e, data: { ...e.data, text: 'stay put' } } : e));
    expect(await verifySeal(edited)).toBe('mismatch');
    expect(await verifySeal(full.filter((e) => e.type !== 'participant.disconnected'))).toBe('partial');
  });
});
