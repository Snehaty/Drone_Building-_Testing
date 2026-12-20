import type { IncidentEvent } from '@cockpit/protocol';
import { useIncidentStore } from '../../incident/store';
import { TESTIDS } from '../../testids';

export function describeEvent(e: IncidentEvent): string {
  const who = e.actorName ?? 'System';
  switch (e.type) {
    case 'incident.started':
      return `Incident started: ${String(e.data.name ?? '')}`;
    case 'incident.moved':
      return `${who} moved the incident to ${Number(e.data.latitude).toFixed(5)}, ${Number(e.data.longitude).toFixed(5)}`;
    case 'incident.ended':
      return `${who} ended the incident`;
    case 'participant.joined':
      return `${who} joined`;
    case 'participant.left':
      return `${who} left`;
    case 'participant.connected':
      return `${who} connected`;
    case 'participant.disconnected':
      return `${who} disconnected`;
    case 'participant.location':
      return `${who} moved`;
    case 'marker.added':
      return `${who} marked ${String(e.data.category)}: ${String(e.data.label)}`;
    case 'marker.updated':
      return `${who} changed a mark${e.data.label ? `: ${String(e.data.label)}` : ''}`;
    case 'marker.removed':
      return `${who} removed a mark`;
    case 'chat.message':
      return e.data.scope === 'direct' ? `${who} messaged ${(e.data.toNames as string[]).join(', ')}` : `${who} to everyone: ${String(e.data.text)}`;
    case 'drone.request':
      return `${who} asked the drone team: ${String(e.data.text)}`;
    case 'drone.position':
      return `${String(e.data.deviceId)} at ${Number(e.data.latitude).toFixed(5)}, ${Number(e.data.longitude).toFixed(5)}`;
    case 'drone.status':
      return `${String(e.data.deviceId)} ${String(e.data.from)} → ${String(e.data.to)}`;
    case 'drone.alert':
      return `${String(e.data.deviceId)} warning: ${String(e.data.message ?? e.data.code)}`;
    case 'freshness.changed':
      return `${String(e.data.deviceId)} link ${String(e.data.from)} → ${String(e.data.to)}`;
    default:
      return `${who}: ${e.type}`;
  }
}

const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour12: false });

export function EventFeed() {
  const events = useIncidentStore((s) => s.events);
  // Position changes are frequent; keep them in the record but out of the live feed.
  const shown = events.filter((e) => e.type !== 'participant.location' && e.type !== 'drone.position').slice(-80).reverse();
  return (
    <section aria-label="What happened">
      <h2>Activity</h2>
      <ol className="feed" data-testid={TESTIDS.feed}>
        {shown.map((e) => (
          <li key={e.seq} data-testid={TESTIDS.feedItem} data-seq={e.seq} data-type={e.type}>
            <time>{time(e.ts)}</time> {describeEvent(e)}
          </li>
        ))}
      </ol>
    </section>
  );
}
