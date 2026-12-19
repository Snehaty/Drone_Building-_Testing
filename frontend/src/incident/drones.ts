import { create } from 'zustand';
import { EXPECTED_INTERVAL_MS, freshnessOf, type DroneFeed, type DroneState, type Freshness, type TelemetryBatch } from '@cockpit/protocol';
import { bug } from './flags';

export interface DroneStoreState {
  drones: Record<string, DroneState>;
  order: string[];
  simConnected: boolean;
  selectedId: string | null;
  applyFeed: (f: DroneFeed) => void;
  applyBatch: (b: TelemetryBatch) => void;
  select: (id: string | null) => void;
  reset: () => void;
}

export const useDroneStore = create<DroneStoreState>((set, get) => ({
  drones: {},
  order: [],
  simConnected: false,
  selectedId: null,

  applyFeed(f) {
    const prev = get().drones;
    const drones: Record<string, DroneState> = {};
    for (const d of f.drones) {
      // Keep what we already hold if it is newer than the feed's copy (feed and batches can cross).
      const mine = prev[d.id];
      const attrs = { ...d.attrs };
      if (mine) for (const [k, v] of Object.entries(mine.attrs)) if (!attrs[k] || attrs[k].receivedAt < v.receivedAt) attrs[k] = v;
      drones[d.id] = { ...d, attrs };
    }
    const order = f.drones.map((d) => d.id);
    const sel = get().selectedId;
    set({ drones, order, simConnected: f.simConnected, selectedId: sel && drones[sel] ? sel : (order[0] ?? null) });
  },

  applyBatch(b) {
    set((s) => {
      let drones = s.drones;
      for (const u of b.updates) {
        const d = drones[u.deviceId];
        if (!d) continue;
        const cur = d.attrs[u.attribute];
        if (cur && cur.receivedAt > u.receivedAt) continue; // an older value arriving late must not overwrite a newer one
        drones = { ...drones, [u.deviceId]: { ...d, attrs: { ...d.attrs, [u.attribute]: { payload: u.payload, receivedAt: u.receivedAt } } } };
      }
      return drones === s.drones ? s : { drones };
    });
  },

  select(id) {
    set({ selectedId: id });
  },

  reset() {
    set({ drones: {}, order: [], simConnected: false, selectedId: null });
  },
}));

/**
 * Freshness of one value as the viewer should see it.
 * Same rule as everywhere else (§8.1); the viewer's own connection and the source's connection both override.
 */
export function droneFreshness(
  receivedAt: number | undefined,
  serverNow: number,
  ctx: { viewerConnected: boolean; sourceConnected: boolean },
): { state: Freshness; ageMs: number | null } {
  const ageMs = receivedAt === undefined ? null : serverNow - receivedAt;
  // Injected defect: this one panel quietly uses 10x looser thresholds than the rest of the product.
  const interval = EXPECTED_INTERVAL_MS.telemetry * (bug('lenient-freshness') ? 10 : 1);
  const connected = ctx.viewerConnected && ctx.sourceConnected;
  return { state: freshnessOf(ageMs, interval, { connected: connected ? undefined : false }), ageMs };
}

/** Everything under one attribute as flat label/value pairs, whatever its shape. */
export function flatten(value: unknown, prefix = ''): { key: string; value: string }[] {
  if (value === null || value === undefined) return prefix ? [{ key: prefix, value: '—' }] : [];
  if (typeof value !== 'object') return [{ key: prefix, value: String(value) }];
  if (Array.isArray(value)) return [{ key: prefix, value: JSON.stringify(value) }];
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k));
}
