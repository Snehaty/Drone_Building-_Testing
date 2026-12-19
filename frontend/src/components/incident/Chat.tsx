import { useEffect, useRef, useState } from 'react';
import { MARKER_LIMITS, type IncidentEvent } from '@cockpit/protocol';
import { incidentClient } from '../../incident/client';
import { bug } from '../../incident/flags';
import { useIncidentStore } from '../../incident/store';

const QUICK = [
  { text: 'Pull back', urgent: true },
  { text: 'Need a medic', urgent: true },
  { text: 'Received', urgent: false },
];

const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour12: false });

export function Chat({ myId }: { myId: string }) {
  const events = useIncidentStore((s) => s.events);
  const people = useIncidentStore((s) => s.participants);
  const receipts = useIncidentStore((s) => s.receipts);
  const pending = useIncidentStore((s) => s.pending).filter((p) => p.type === 'chat');
  const [text, setText] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [to, setTo] = useState<string[]>([]); // empty = everyone
  const endRef = useRef<HTMLDivElement>(null);
  const msgs = events.filter((e) => e.type === 'chat.message');
  const others = people.filter((p) => p.id !== myId && p.leftAt === null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [msgs.length, pending.length]);

  function send(t: string, u: boolean) {
    const body = t.trim();
    if (!body) return;
    const recipients = to.filter((id) => others.some((o) => o.id === id));
    incidentClient.submit('chat', { text: body, urgent: u, to: recipients.length ? recipients : undefined }, body);
    setText('');
    setUrgent(false);
  }

  const status = (e: IncidentEvent) => {
    if (e.actorId !== myId) return null;
    const seen = receipts[e.seq] ?? [];
    const audience = e.data.scope === 'direct' ? (e.data.toNames as string[]).length : others.length;
    return audience === 0 ? 'Sent' : `Delivered to ${seen.length} of ${audience}`;
  };

  return (
    <section aria-label="Messages" className="tool chat">
      <h2>Messages</h2>
      <div className="msgs" data-testid="chat-log" role={bug('a11y-unlabeled') ? undefined : 'log'} aria-live={bug('a11y-unlabeled') ? undefined : 'polite'}>
        {msgs.map((e) => (
          <div key={e.seq} className={`msg ${e.actorId === myId ? 'mine' : ''} ${e.data.urgent ? 'urgent' : ''}`} data-testid="chat-msg" data-seq={e.seq} data-scope={String(e.data.scope)} data-from={e.actorName ?? ''} data-text={String(e.data.text)}>
            <div className="msg-head">
              <strong>{e.actorId === myId ? 'You' : e.actorName}</strong>
              <span className="muted small">
                {e.data.scope === 'direct' ? `to ${e.actorId === myId ? (e.data.toNames as string[]).join(', ') : 'you'}` : 'to everyone'} · {time(e.ts)}
              </span>
              {e.data.urgent === true && <em className="tag tag-urgent">urgent</em>}
            </div>
            <div>{String(e.data.text)}</div>
            {status(e) && <div className="muted small" data-testid="chat-status">{status(e)}</div>}
          </div>
        ))}
        {pending.map((p) => (
          <div key={p.id} className="msg mine pending" data-testid="chat-pending" data-status={p.status}>
            <div>{p.label}</div>
            <div className="muted small">{p.status === 'failed' ? `Not sent: ${p.error}` : 'Sending… will go out when connected'}</div>
            {p.status === 'failed' && <button type="button" onClick={() => incidentClient.retry(p.id)}>Retry</button>}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div className="to" role="group" aria-label="Send to">
        <button type="button" data-testid="chat-to-all" className={to.length === 0 ? 'active' : ''} aria-pressed={to.length === 0} onClick={() => setTo([])}>Everyone</button>
        {others.map((p) => (
          <button key={p.id} type="button" data-testid={`chat-to-${p.id}`} data-name={p.name} className={to.includes(p.id) ? 'active' : ''} aria-pressed={to.includes(p.id)} onClick={() => setTo((cur) => (cur.includes(p.id) ? cur.filter((x) => x !== p.id) : [...cur, p.id]))}>
            {p.name}
          </button>
        ))}
      </div>
      <div className="quick">
        {QUICK.map((q) => (
          <button key={q.text} type="button" data-testid="chat-quick" className={q.urgent ? 'danger' : ''} onClick={() => send(q.text, q.urgent)}>{q.text}</button>
        ))}
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(text, urgent); }}>
        <input data-testid="chat-input" value={text} maxLength={MARKER_LIMITS.text} onChange={(e) => setText(e.target.value)} placeholder={to.length ? 'Message to selected people' : 'Message to everyone'} aria-label={bug('a11y-unlabeled') ? undefined : 'Message'} />
        <label className="urgent-toggle"><input data-testid="chat-urgent" type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> Urgent</label>
        <button className="primary" type="submit" data-testid="chat-send" disabled={!text.trim()}>Send</button>
      </form>
    </section>
  );
}
