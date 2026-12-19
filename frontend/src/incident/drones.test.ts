import { beforeEach, describe, expect, it } from 'vitest';
import { droneFreshness, flatten, useDroneStore } from './drones';

const ok = { viewerConnected: true, sourceConnected: true };
const T0 = 1_000_000;

describe('droneFreshness (one rule, §8.1)', () => {
  it('uses the same thresholds as the rest of the product', () => {
    expect(droneFreshness(T0, T0 + 2999, ok).state).toBe('live');
    expect(droneFreshness(T0, T0 + 3000, ok).state).toBe('delayed');
    expect(droneFreshness(T0, T0 + 9999, ok).state).toBe('delayed');
    expect(droneFreshness(T0, T0 + 10000, ok).state).toBe('stale');
  });
  it('is unavailable when never reported, disconnected when either end is down', () => {
    expect(droneFreshness(undefined, T0, ok).state).toBe('unavailable');
    expect(droneFreshness(T0, T0, { ...ok, viewerConnected: false }).state).toBe('disconnected');
    expect(droneFreshness(T0, T0, { ...ok, sourceConnected: false }).state).toBe('disconnected');
  });
});

describe('flatten', () => {
  it('shows any shape without knowing it in advance', () => {
    expect(flatten({ a: 1, b: { c: 'x', d: [1, 2] }, e: null })).toEqual([
      { key: 'a', value: '1' },
      { key: 'b.c', value: 'x' },
      { key: 'b.d', value: '[1,2]' },
      { key: 'e', value: '—' },
    ]);
  });
});

describe('drone store ordering', () => {
  beforeEach(() => useDroneStore.getState().reset());
  const feed = { drones: [{ id: 'd1', name: 'D1', attrs: {} }], simConnected: true, serverTime: 1 };

  it('an older value arriving late never overwrites a newer one', () => {
    const s = useDroneStore.getState();
    s.applyFeed(feed);
    s.applyBatch({ serverTime: 2, updates: [{ deviceId: 'd1', attribute: 'battery', payload: { percent: 80 }, receivedAt: 200 }] });
    s.applyBatch({ serverTime: 3, updates: [{ deviceId: 'd1', attribute: 'battery', payload: { percent: 90 }, receivedAt: 100 }] });
    expect(useDroneStore.getState().drones.d1.attrs.battery.payload).toEqual({ percent: 80 });
  });

  it('ignores updates for a drone that is not in the feed', () => {
    const s = useDroneStore.getState();
    s.applyFeed(feed);
    s.applyBatch({ serverTime: 2, updates: [{ deviceId: 'ghost', attribute: 'battery', payload: {}, receivedAt: 1 }] });
    expect(Object.keys(useDroneStore.getState().drones)).toEqual(['d1']);
  });
});
