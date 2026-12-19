import { EXPECTED_INTERVAL_MS, freshnessOf } from '@cockpit/protocol';
import { useDroneStore } from '../../incident/drones';
import { useNow } from '../../incident/hooks';

const LABEL = { live: 'Live', delayed: 'Delayed', stale: 'Stale', disconnected: 'Disconnected', unavailable: 'Unavailable' } as const;

/**
 * Always-visible warning in the header when drone data is not live, whichever tab you are on.
 * Without it, someone reading chat would not learn the drones went quiet (the dots just turn grey).
 */
export function DroneLinkChip({ viewerConnected }: { viewerConnected: boolean }) {
  const drones = useDroneStore((s) => s.drones);
  const simConnected = useDroneStore((s) => s.simConnected);
  const now = useNow(1000);
  const list = Object.values(drones);
  if (list.length === 0) return null;
  const newest = Math.max(...list.flatMap((d) => Object.values(d.attrs).map((a) => a.receivedAt)), 0);
  const ageMs = newest ? now - newest : null;
  const connected = viewerConnected && simConnected;
  const state = freshnessOf(ageMs, EXPECTED_INTERVAL_MS.telemetry, { connected: connected ? undefined : false });
  if (state === 'live') return null;
  return (
    <span className={`pill pill-warn fresh-${state}`} role="status" data-testid="drone-link-warning" data-state={state}>
      Drone data: {LABEL[state]}
      {ageMs !== null && state !== 'disconnected' ? ` · ${Math.round(ageMs / 1000)}s ago` : ''}
    </span>
  );
}
