import { useMemo } from 'react';
import { foldMarkers } from '@cockpit/protocol';
import { droneFreshness, useDroneStore } from '../../incident/drones';
import { formatElapsed, useNow } from '../../incident/hooks';
import { useIncidentStore } from '../../incident/store';
import { describeEvent } from './EventFeed';

const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour12: false });

/** "What is going on right now", built from the record so a newcomer needs no briefing (FR-5.1). */
export function SituationCard({ myId }: { myId: string }) {
  const incident = useIncidentStore((s) => s.incident);
  const events = useIncidentStore((s) => s.events);
  const people = useIncidentStore((s) => s.participants);
  const link = useIncidentStore((s) => s.link);
  const offset = useIncidentStore((s) => s.clockOffsetMs);
  const drones = useDroneStore();
  const now = useNow(1000) + offset;
  const marks = useMemo(() => foldMarkers(events), [events]);

  if (!incident) return null;
  const me = people.find((p) => p.id === myId);
  const missed = me ? events.filter((e) => e.ts < me.joinedAt && e.type !== 'participant.location' && e.type !== 'drone.position').length : 0;
  const here = people.filter((p) => p.leftAt === null);
  const restrictions = marks.filter((m) => ['no-go', 'staging', 'search'].includes(m.category));
  const hazards = marks.filter((m) => ['hazard', 'sighting', 'note'].includes(m.category));
  const urgent = events.filter((e) => e.type === 'chat.message' && e.data.urgent === true).slice(-3).reverse();
  const asks = events.filter((e) => e.type === 'drone.request').slice(-3).reverse();
  const recent = events.filter((e) => !['participant.location', 'drone.position', 'chat.message'].includes(e.type)).slice(-5).reverse();
  const ctx = { viewerConnected: link === 'connected', sourceConnected: drones.simConnected };

  return (
    <details open className="situation" data-testid="situation">
      <summary>Situation</summary>
      <p data-testid="situation-headline">
        <strong>{incident.name}</strong> · {incident.status === 'ended' ? 'ended' : 'running'} for {formatElapsed((incident.endedAt ?? now) - incident.startedAt)} · {here.length} {here.length === 1 ? 'person' : 'people'} here
      </p>
      {missed > 0 && <p className="muted small" data-testid="situation-missed">{missed} things happened before you joined. They are summarised below.</p>}

      <h3>Boundaries and places</h3>
      <ul data-testid="situation-restrictions">
        {restrictions.length === 0 && <li className="muted">None set.</li>}
        {restrictions.map((m) => <li key={m.id} data-category={m.category}><strong>{m.category}</strong>: {m.label} <span className="muted small">({m.createdBy.name}, {time(m.updatedAt)}{m.updatedAt !== m.createdAt ? ', changed' : ''})</span></li>)}
      </ul>

      <h3>Hazards and sightings</h3>
      <ul data-testid="situation-hazards">
        {hazards.length === 0 && <li className="muted">None reported.</li>}
        {hazards.map((m) => <li key={m.id} data-category={m.category}><strong>{m.label}</strong> <span className="muted small">({m.category}, {m.createdBy.name}, {time(m.createdAt)})</span></li>)}
      </ul>

      <h3>Drones</h3>
      <ul data-testid="situation-drones">
        {drones.order.length === 0 && <li className="muted">No drones connected.</li>}
        {drones.order.map((id) => {
          const d = drones.drones[id];
          const fs = (d.attrs.flight_status?.payload as { flight_status?: string } | undefined)?.flight_status ?? 'unknown';
          const bat = (d.attrs.battery?.payload as { percent?: number } | undefined)?.percent;
          const f = droneFreshness(Math.max(...Object.values(d.attrs).map((a) => a.receivedAt), 0) || undefined, now, ctx);
          return <li key={id} data-drone-id={id}><strong>{d.name}</strong>: {fs.replace('_', ' ')}{bat !== undefined ? `, battery ${Math.round(bat)}%` : ''} · {f.state}</li>;
        })}
      </ul>

      {urgent.length > 0 && (
        <>
          <h3>Urgent messages</h3>
          <ul data-testid="situation-urgent">
            {urgent.map((e) => <li key={e.seq}><span className="muted small">{time(e.ts)}</span> <strong>{e.actorName}</strong>: {String(e.data.text)}</li>)}
          </ul>
        </>
      )}
      {asks.length > 0 && (
        <>
          <h3>Asked of the drone team</h3>
          <ul data-testid="situation-requests">
            {asks.map((e) => <li key={e.seq}><span className="muted small">{time(e.ts)}</span> {e.actorName}: {String(e.data.text)}</li>)}
          </ul>
        </>
      )}
      <h3>Latest</h3>
      <ul data-testid="situation-recent">
        {recent.map((e) => <li key={e.seq}><span className="muted small">{time(e.ts)}</span> {describeEvent(e)}</li>)}
      </ul>
    </details>
  );
}
