import { useState } from 'react';
import { useIncidentStore } from '../../incident/store';

/** An urgent message from someone else stays on screen, big, until it is acknowledged. */
export function UrgentBanner({ myId }: { myId: string }) {
  const events = useIncidentStore((s) => s.events);
  const ended = useIncidentStore((s) => s.incident?.status === 'ended');
  const [seen, setSeen] = useState<number[]>([]);
  const e = [...events].reverse().find((x) => x.type === 'chat.message' && x.data.urgent === true && x.actorId !== myId && !seen.includes(x.seq));
  // Once the incident is over, an old order must not sit on top of the header that says it is over.
  if (!e || ended) return null;
  return (
    <div className="urgent-banner" role="alertdialog" aria-live="assertive" data-testid="urgent-banner" data-seq={e.seq}>
      <div>
        <strong>{e.actorName}</strong>: {String(e.data.text)}
      </div>
      <button type="button" data-testid="urgent-ack" onClick={() => setSeen((s) => [...s, e.seq])}>Got it</button>
    </div>
  );
}
