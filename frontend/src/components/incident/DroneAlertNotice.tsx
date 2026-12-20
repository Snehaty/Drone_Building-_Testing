import { useState } from 'react';
import { useNow } from '../../incident/hooks';
import { useIncidentStore } from '../../incident/store';

const FRESH_MS = 120_000;

/**
 * A drone warning (low battery, a drone about to land) is shown to everyone, whichever tab they are on,
 * until they dismiss it or two minutes pass. People relying on a drone's view must hear it is about to go.
 */
export function DroneAlertNotice() {
  const events = useIncidentStore((s) => s.events);
  const offset = useIncidentStore((s) => s.clockOffsetMs);
  const now = useNow(1000) + offset;
  const [dismissed, setDismissed] = useState<number[]>([]);
  const e = [...events].reverse().find((x) => x.type === 'drone.alert' && !dismissed.includes(x.seq) && now - x.ts < FRESH_MS);
  if (!e) return null;
  const level = String(e.data.level ?? 'warning');
  return (
    <div className={`banner banner-alert banner-alert-${level}`} role="alert" data-testid="drone-alert-notice" data-level={level} data-seq={e.seq}>
      <span>Drone warning: {String(e.data.message ?? e.data.code)}</span>
      <button type="button" data-testid="drone-alert-dismiss" onClick={() => setDismissed((d) => [...d, e.seq])}>Dismiss</button>
    </div>
  );
}
