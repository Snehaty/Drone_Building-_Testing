/**
 * The oracle: what is TRUE, learned from places other than the UI under test.
 *  - freshness rules are re-typed from the requirements document (section 8.1), NOT imported from the product
 *  - drone truth comes from the simulator's control API
 *  - incident truth comes from the server's record API
 * If the product and this file disagree, the product is wrong until proven otherwise.
 */
export const API = process.env.QA_API ?? 'http://localhost:4000/api';
export const APP = process.env.QA_APP ?? 'http://localhost:5173';

export type Fresh = 'live' | 'delayed' | 'stale' | 'disconnected' | 'unavailable';

/** Requirements 8.1. interval = how often the source is expected to report, in seconds. */
export function expectedFreshness(o: { ageSec: number | null; intervalSec: number; viewerConnected: boolean; sourceConnected: boolean }): Fresh {
  if (!o.viewerConnected || !o.sourceConnected) return 'disconnected';
  if (o.ageSec === null) return 'unavailable';
  if (o.ageSec < 3 * o.intervalSec) return 'live';
  if (o.ageSec < 10 * o.intervalSec) return 'delayed';
  return 'stale';
}

export const json = async (path: string, init?: RequestInit) => {
  const go = () => fetch(API + path, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  const res = await go().catch(() => go()); // a pooled connection may have gone stale during a long run
  let body: any = null;
  try { body = await res.json(); } catch { /* empty */ }
  return { status: res.status, body };
};
export const post = (path: string, body?: unknown, headers?: Record<string, string>) => json(path, { method: 'POST', body: JSON.stringify(body ?? {}), headers });

export const sim = {
  state: async () => (await json('/control/state')).body,
  reset: () => post('/control/sim', { action: 'reset' }),
  start: () => post('/control/sim', { action: 'start' }),
  command: (deviceId: string, type: string, extra: object = {}) => post('/control/command', { deviceId, type, ...extra }),
};
export const faults = {
  set: (kind: string, extra: object = {}) => post('/control/fault', { kind, ...extra }),
  clear: () => json('/control/fault', { method: 'DELETE' }),
};
export const inject = (topic: string, payload: unknown) => post('/control/inject', { topic, payload });

/** What the server says happened in an incident (using the owner's review link). */
export const record = async (id: string, token: string) => {
  const r = await json(`/incidents/${id}/record`, { headers: { 'x-review-token': token } });
  return { status: r.status, snapshot: r.body as any };
};

export const metres = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371000, d = Math.PI / 180;
  const dLat = (lat2 - lat1) * d, dLon = (lon2 - lon1) * d;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * d) * Math.cos(lat2 * d) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};
