import type { Freshness } from '@cockpit/protocol';
import { TESTIDS } from '../../testids';

const LABEL: Record<Freshness, string> = {
  live: 'Live',
  delayed: 'Delayed',
  stale: 'Stale',
  disconnected: 'Disconnected',
  unavailable: 'Unavailable',
};

export function FreshnessBadge({ state, ageMs, what }: { state: Freshness; ageMs?: number | null; what?: string }) {
  const age = ageMs != null && state !== 'live' && state !== 'unavailable' ? ` · ${Math.round(ageMs / 1000)}s ago` : '';
  return (
    <span
      className={`fresh fresh-${state}`}
      data-testid={TESTIDS.freshness}
      data-state={state}
      data-what={what}
      title={what ? `${what}: ${LABEL[state]}` : LABEL[state]}
    >
      {LABEL[state]}
      {age}
    </span>
  );
}
