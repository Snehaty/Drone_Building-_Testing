import { EXPECTED_INTERVAL_MS, freshnessOf } from '@cockpit/protocol';
import { useIncidentStore } from '../../incident/store';
import { useNow } from '../../incident/hooks';
import { TESTIDS } from '../../testids';
import { FreshnessBadge } from './FreshnessBadge';

export function Roster({ myId }: { myId: string }) {
  const participants = useIncidentStore((s) => s.participants);
  const offset = useIncidentStore((s) => s.clockOffsetMs);
  const link = useIncidentStore((s) => s.link);
  const now = useNow(1000) + offset; // server-time "now"
  const present = participants.filter((p) => p.leftAt === null);
  const gone = participants.filter((p) => p.leftAt !== null);

  const row = (p: (typeof participants)[number]) => {
    const left = p.leftAt !== null;
    // If *my* link is down, nothing I am looking at can be called live.
    const viewerDown = link !== 'connected';
    const age = p.location ? now - p.location.updatedAt : null;
    const loc = freshnessOf(age, EXPECTED_INTERVAL_MS.participantLocation, {
      connected: p.connected && !viewerDown ? undefined : false,
    });
    return (
      <li
        key={p.id}
        className="roster-row"
        data-testid={TESTIDS.rosterRow}
        data-participant-id={p.id}
        data-name={p.name}
        data-state={left ? 'left' : p.connected ? 'connected' : 'disconnected'}
      >
        <span className="roster-name">
          {p.name}
          {p.id === myId ? ' (you)' : ''}
          {p.isOwner ? <em className="tag">owner</em> : null}
        </span>
        <span className="roster-status">{left ? 'Left' : p.connected ? 'Connected' : 'Disconnected'}</span>
        {!left && <FreshnessBadge state={loc} ageMs={age} what="location" />}
      </li>
    );
  };

  return (
    <section aria-label="Participants">
      <h2>People ({present.length})</h2>
      <ul className="roster" data-testid={TESTIDS.roster}>
        {present.map(row)}
        {gone.map(row)}
      </ul>
    </section>
  );
}
