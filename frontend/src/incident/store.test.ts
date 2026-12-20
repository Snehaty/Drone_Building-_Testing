import { beforeEach, describe, expect, it } from 'vitest';
import type { IncidentEvent, IncidentSnapshot } from '@cockpit/protocol';
import { useIncidentStore } from './store';

const ev = (seq: number, type: IncidentEvent['type'], actorId: string | null, extra: Partial<IncidentEvent> = {}): IncidentEvent => ({
  seq,
  ts: 1000 + seq,
  type,
  actorId,
  actorName: actorId ? `name-${actorId}` : null,
  data: {},
  ...extra,
});

const snap = (events: IncidentEvent[], lastSeq: number): IncidentSnapshot => ({
  incident: { id: 'i1', name: 'Fire', status: 'active', location: { latitude: 1, longitude: 2 }, startedAt: 1000, endedAt: null },
  participants: [],
  events,
  lastSeq,
  serverTime: 5000,
});

beforeEach(() => useIncidentStore.getState().reset());

describe('incident store', () => {
  it('ignores an event it already has (snapshot overlap) and applies the next one in order', () => {
    const s = useIncidentStore.getState();
    s.applySnapshot(snap([ev(1, 'incident.started', null)], 1));
    s.applyEvent(ev(1, 'incident.started', null));
    s.applyEvent(ev(2, 'participant.joined', 'a'));
    expect(useIncidentStore.getState().events.map((e) => e.seq)).toEqual([1, 2]);
    expect(useIncidentStore.getState().participants).toHaveLength(1);
  });

  it('flags a gap instead of applying out of order', () => {
    const s = useIncidentStore.getState();
    s.applySnapshot(snap([], 1));
    s.applyEvent(ev(3, 'participant.joined', 'a'));
    expect(useIncidentStore.getState().needsResync).toBe(true);
    expect(useIncidentStore.getState().participants).toHaveLength(0);
  });

  it('tracks join, connect, location, disconnect, leave', () => {
    const s = useIncidentStore.getState();
    s.applySnapshot(snap([], 0));
    s.applyEvent(ev(1, 'participant.joined', 'a'));
    s.applyEvent(ev(2, 'participant.connected', 'a'));
    s.applyEvent(ev(3, 'participant.location', 'a', { data: { latitude: 5, longitude: 6 } }));
    let p = useIncidentStore.getState().participants[0];
    expect(p.connected).toBe(true);
    expect(p.location).toMatchObject({ latitude: 5, longitude: 6 });
    s.applyEvent(ev(4, 'participant.disconnected', 'a'));
    s.applyEvent(ev(5, 'participant.left', 'a'));
    p = useIncidentStore.getState().participants[0];
    expect(p.connected).toBe(false);
    expect(p.leftAt).not.toBeNull();
  });

  it('moves the incident when the owner moves it', () => {
    const s = useIncidentStore.getState();
    s.applySnapshot(snap([], 0));
    const before = useIncidentStore.getState().incident!.location;
    s.applyEvent({ ...ev(1, 'incident.moved', 'a'), data: { latitude: 5, longitude: 6 } });
    expect(useIncidentStore.getState().incident?.location).toEqual({ latitude: 5, longitude: 6 });
    expect(before).not.toEqual({ latitude: 5, longitude: 6 });
  });

  it('marks the incident ended from the event', () => {
    const s = useIncidentStore.getState();
    s.applySnapshot(snap([], 0));
    s.applyEvent(ev(1, 'incident.ended', 'a'));
    expect(useIncidentStore.getState().incident?.status).toBe('ended');
  });

  it('a reconnect snapshot merges the missed tail without duplicating', () => {
    const s = useIncidentStore.getState();
    s.applySnapshot(snap([ev(1, 'incident.started', null), ev(2, 'participant.joined', 'a')], 2));
    s.applySnapshot(snap([ev(3, 'participant.left', 'a')], 3));
    expect(useIncidentStore.getState().events.map((e) => e.seq)).toEqual([1, 2, 3]);
  });
});

describe('before the first snapshot', () => {
  it('ignores live events instead of treating them as a gap (this used to cause a reconnect storm)', () => {
    useIncidentStore.getState().reset();
    useIncidentStore.getState().applyEvent(ev(3, 'participant.connected', 'a'));
    expect(useIncidentStore.getState().needsResync).toBe(false);
    expect(useIncidentStore.getState().events).toHaveLength(0);
  });
});

describe('server restarted and is behind the client', () => {
  it('rebuilds from the snapshot instead of ignoring every new event', () => {
    const s = useIncidentStore.getState();
    s.applySnapshot(snap([ev(1, 'incident.started', null), ev(2, 'participant.joined', 'a'), ev(3, 'participant.connected', 'a')], 3));
    // server comes back having only kept seq 1..2
    s.applySnapshot(snap([ev(1, 'incident.started', null), ev(2, 'participant.joined', 'a')], 2));
    expect(useIncidentStore.getState().lastSeq).toBe(2);
    useIncidentStore.getState().applyEvent(ev(3, 'participant.disconnected', 'a'));
    expect(useIncidentStore.getState().events.map((e) => e.seq)).toEqual([1, 2, 3]);
  });
});
