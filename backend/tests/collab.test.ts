import { beforeEach, describe, expect, it } from 'vitest';
import { foldMarkers, type IncidentEvent } from '@cockpit/protocol';
import { BugFlags } from '../src/incident/flags';
import { IncidentError, IncidentService } from '../src/incident/service';

let flags: BugFlags;
let svc: IncidentService;
let id: string;
let owner: string, ravi: string, meena: string;
const P = (latitude: number, longitude: number) => ({ latitude, longitude });

beforeEach(() => {
  flags = new BugFlags();
  svc = new IncidentService({ flags });
  const c = svc.create({ name: 'Fire', ownerName: 'Asha', location: P(1, 2) });
  id = c.incident.id;
  owner = c.participant.id;
  const j = (name: string) => svc.join(id, { token: c.joinToken, name }).participant.id;
  ravi = j('Ravi');
  meena = j('Meena');
});
const events = (viewer: string | null = owner): IncidentEvent[] => svc.snapshot(id, viewer).events;
const err = (fn: () => unknown) => {
  try { fn(); } catch (e) { return e as IncidentError; }
  throw new Error('expected an error');
};

describe('marks', () => {
  it('the owner can move the incident; everyone sees it and the record keeps where it was', () => {
    const ev = svc.moveIncident(id, owner, P(3, 4));
    expect(ev.type).toBe('incident.moved');
    expect(ev.data).toMatchObject({ latitude: 3, longitude: 4, from: P(1, 2) });
    expect(svc.snapshot(id, ravi).incident.location).toEqual(P(3, 4));
  });

  it('nobody but the owner can move the incident, and a bad place is refused', () => {
    expect(err(() => svc.moveIncident(id, ravi, P(3, 4))).status).toBe(403);
    expect(err(() => svc.moveIncident(id, owner, { latitude: 200, longitude: 0 })).status).toBe(400);
    expect(svc.snapshot(id, owner).incident.location).toEqual(P(1, 2));
  });

  it('an ended incident cannot be moved', () => {
    svc.end(id, owner);
    expect(err(() => svc.moveIncident(id, owner, P(3, 4))).status).toBe(409);
  });

  it('point, line and area are stored with their geometry and who made them', () => {
    svc.addMarker(id, ravi, { kind: 'point', category: 'hazard', label: 'Gas cylinder venting', points: [P(1.1, 2.1)] });
    svc.addMarker(id, owner, { kind: 'line', category: 'no-go', label: 'North access road', points: [P(1, 2), P(1.1, 2.2)] });
    svc.addMarker(id, owner, { kind: 'area', category: 'staging', label: 'Paramedics', points: [P(0, 0), P(0, 1), P(1, 1)] });
    const m = foldMarkers(events());
    expect(m.map((x) => [x.kind, x.createdBy.name])).toEqual([['point', 'Ravi'], ['line', 'Asha'], ['area', 'Asha']]);
    expect(m[0].points).toEqual([P(1.1, 2.1)]);
  });

  it('rejects geometry that does not make sense', () => {
    const bad = (kind: string, points: unknown[]) => err(() => svc.addMarker(id, owner, { kind, category: 'note', label: 'x', points })).status;
    expect(bad('point', [P(1, 1), P(2, 2)])).toBe(400);
    expect(bad('line', [P(1, 1)])).toBe(400);
    expect(bad('area', [P(1, 1), P(2, 2)])).toBe(400);
    expect(bad('point', [{ latitude: 91, longitude: 0 }])).toBe(400);
    expect(err(() => svc.addMarker(id, owner, { kind: 'point', category: 'note', label: '  ', points: [P(1, 1)] })).status).toBe(400);
    expect(err(() => svc.addMarker(id, owner, { kind: 'point', category: 'volcano', label: 'x', points: [P(1, 1)] })).status).toBe(400);
  });

  it('growing the no-go area replaces the old boundary (6.2: the old one no longer applies)', () => {
    const e = svc.addMarker(id, owner, { kind: 'area', category: 'no-go', label: 'No-go', points: [P(0, 0), P(0, 1), P(1, 1)] });
    const mid = e.data.markerId as string;
    svc.updateMarker(id, owner, { markerId: mid, points: [P(0, 0), P(0, 2), P(2, 2), P(2, 0)] });
    const m = foldMarkers(events());
    expect(m).toHaveLength(1);
    expect(m[0].points).toHaveLength(4);
    svc.removeMarker(id, ravi, mid);
    expect(foldMarkers(events())).toHaveLength(0);
    expect(err(() => svc.removeMarker(id, ravi, mid)).status).toBe(404);
  });

  it('a retried add (same clientMsgId) is recognised, not applied twice', () => {
    const a = svc.addMarker(id, ravi, { kind: 'point', category: 'note', label: 'x', points: [P(1, 1)] }, 'c1');
    const b = svc.addMarker(id, ravi, { kind: 'point', category: 'note', label: 'x', points: [P(1, 1)] }, 'c1');
    expect(b.seq).toBe(a.seq);
    expect(foldMarkers(events())).toHaveLength(1);
  });

  it('accepts a small image and rejects non-images and huge ones', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(svc.addMarker(id, ravi, { kind: 'point', category: 'sighting', label: 'roof', points: [P(1, 1)], image: png }).data.image).toBe(png);
    expect(err(() => svc.addMarker(id, ravi, { kind: 'point', category: 'note', label: 'x', points: [P(1, 1)], image: 'data:text/html;base64,PGI+' })).status).toBe(400);
    expect(err(() => svc.addMarker(id, ravi, { kind: 'point', category: 'note', label: 'x', points: [P(1, 1)], image: 'data:image/png;base64,' + 'A'.repeat(450_000) })).status).toBe(413);
  });
});

describe('chat', () => {
  it('a message to everyone is seen by everyone', () => {
    svc.chat(id, owner, { text: 'All crews pull back', urgent: true });
    for (const who of [owner, ravi, meena]) expect(events(who).some((e) => e.type === 'chat.message' && e.data.urgent === true)).toBe(true);
  });

  it('a direct message reaches only the people it is addressed to (and the sender)', () => {
    svc.chat(id, owner, { text: 'Move the drone closer?', to: [ravi] });
    const has = (who: string) => events(who).some((e) => e.type === 'chat.message');
    expect(has(owner)).toBe(true);
    expect(has(ravi)).toBe(true);
    expect(has(meena)).toBe(false); // must not leak
    const e = events(ravi).find((x) => x.type === 'chat.message')!;
    expect(e.data).toMatchObject({ scope: 'direct', toNames: ['Ravi'] });
  });

  it('a group message goes to exactly that group', () => {
    svc.chat(id, owner, { text: 'Tank team only', to: [ravi, meena] });
    expect(events(ravi).length).toBe(events(meena).length);
    expect(events(ravi).filter((e) => e.type === 'chat.message')).toHaveLength(1);
  });

  it('refuses empty, over-long and unknown-recipient messages', () => {
    expect(err(() => svc.chat(id, owner, { text: '  ' })).status).toBe(400);
    expect(err(() => svc.chat(id, owner, { text: 'x'.repeat(501) })).status).toBe(400);
    expect(err(() => svc.chat(id, owner, { text: 'hi', to: ['p_nobody'] })).status).toBe(400);
  });

  it('records who has seen a message and tells the sender, once per person', () => {
    const seen: { seq: number; by: string }[] = [];
    svc.on('receipt', (_i, r) => seen.push(r));
    const e = svc.chat(id, owner, { text: 'Did it land?' });
    svc.receipt(id, ravi, e.seq);
    svc.receipt(id, ravi, e.seq); // duplicate
    svc.receipt(id, owner, e.seq); // sender cannot receipt their own
    expect(seen.map((s) => s.by)).toEqual([ravi]);
    expect(svc.snapshot(id, owner).receipts![e.seq]).toEqual([ravi]);
    expect(svc.snapshot(id, ravi).receipts).toEqual({});
  });

  it('nobody can receipt a private message they were not sent', () => {
    const e = svc.chat(id, owner, { text: 'secret', to: [ravi] });
    svc.receipt(id, meena, e.seq);
    expect(svc.snapshot(id, owner).receipts![e.seq] ?? []).toEqual([]);
  });
});

describe('requests to the drone team', () => {
  it('carries what is wanted and where', () => {
    const e = svc.droneRequest(id, ravi, { kind: 'look', text: 'Check behind building C', point: P(1.2, 2.2) });
    expect(e.data).toMatchObject({ kind: 'look', text: 'Check behind building C', point: P(1.2, 2.2) });
    expect(svc.droneRequest(id, ravi, { kind: 'follow', text: 'Stay on us' }).data.kind).toBe('follow');
  });
});

describe('after the incident ends the record is read-only', () => {
  it('rejects every kind of write', () => {
    svc.end(id, owner);
    for (const fn of [
      () => svc.chat(id, ravi, { text: 'late' }),
      () => svc.addMarker(id, ravi, { kind: 'point', category: 'note', label: 'x', points: [P(1, 1)] }),
      () => svc.setLocation(id, ravi, P(1, 1)),
      () => svc.droneRequest(id, ravi, { text: 'x' }),
    ]) expect(err(fn).status).toBe(409);
  });
});

describe('injected defects', () => {
  it('chat-leak delivers a direct message to everyone', () => {
    flags.set(['chat-leak']);
    svc.chat(id, owner, { text: 'private', to: [ravi] });
    expect(events(meena).some((e) => e.type === 'chat.message')).toBe(true);
  });
  it('retry-duplicates applies a retried add twice', () => {
    flags.set(['retry-duplicates']);
    svc.addMarker(id, ravi, { kind: 'point', category: 'note', label: 'x', points: [P(1, 1)] }, 'c1');
    svc.addMarker(id, ravi, { kind: 'point', category: 'note', label: 'x', points: [P(1, 1)] }, 'c1');
    expect(foldMarkers(events())).toHaveLength(2);
  });
});
