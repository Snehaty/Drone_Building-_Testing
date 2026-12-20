import { EXPECTED_INTERVAL_MS, freshnessOf } from '@cockpit/protocol';
import type { DroneState, Freshness } from '@cockpit/protocol';
import { useState } from 'react';
import { incidentClient } from '../../incident/client';
import { droneFreshness, useDroneStore } from '../../incident/drones';
import { bug } from '../../incident/flags';
import { useMyLocation } from '../../incident/myLocation';
import { useNow } from '../../incident/hooks';
import { useIncidentStore } from '../../incident/store';
import { TESTIDS } from '../../testids';
import { DroneVideo } from './DroneVideo';
import { FreshnessBadge } from './FreshnessBadge';
import { Fields } from './Fields';

const CORE: { attr: string; title: string }[] = [
  { attr: 'flight_status', title: 'State' },
  { attr: 'global_position', title: 'Position' },
  { attr: 'battery', title: 'Battery' },
  { attr: 'video', title: 'Video' },
];
const HIDDEN = new Set(['alerts']);

function AskDroneTeam() {
  const mine = useMyLocation((s) => s.pos);
  const events = useIncidentStore((s) => s.events);
  const [kind, setKind] = useState<'look' | 'follow'>('look');
  const [text, setText] = useState('');
  const [here, setHere] = useState(true);
  const reqs = events.filter((e) => e.type === 'drone.request').slice(-5).reverse();
  const send = () => {
    if (!text.trim()) return;
    incidentClient.submit('drone.request', { kind, text: text.trim(), point: here && mine ? mine : undefined }, `Ask drone team: ${text.trim()}`);
    setText('');
  };
  return (
    <>
    {/* Requests are shown outside the collapsed form: the pilot must see them arrive without opening anything. */}
      {reqs.length > 0 && (
        <>
        <h3 className="req-title">Requests to the drone team</h3>
        <ul className="warnings" data-testid="req-list">
          {reqs.map((r) => (
            <li key={r.seq} data-testid="req-item" data-kind={String(r.data.kind)}>
              <time>{new Date(r.ts).toLocaleTimeString([], { hour12: false })}</time> {r.actorName}: {String(r.data.text)}
              {r.data.point ? ` @ ${(r.data.point as { latitude: number }).latitude.toFixed(5)}, ${(r.data.point as { longitude: number }).longitude.toFixed(5)}` : ''}
            </li>
          ))}
        </ul>
        </>
      )}
    <details className="ask" data-testid="ask-drone">
      <summary>Ask the drone team</summary>
      <div className="seg" role="group" aria-label="Request type">
        <button type="button" data-testid="req-look" aria-pressed={kind === 'look'} className={kind === 'look' ? 'active' : ''} onClick={() => setKind('look')}>Look at a place</button>
        <button type="button" data-testid="req-follow" aria-pressed={kind === 'follow'} className={kind === 'follow' ? 'active' : ''} onClick={() => setKind('follow')}>Stay on me</button>
      </div>
      <input data-testid="req-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === 'look' ? 'Check behind building C' : 'Keep watching our crew'} aria-label="Request" />
      <label className="share-toggle"><input type="checkbox" checked={here} onChange={(e) => setHere(e.target.checked)} /> Use my location as the place{!mine ? ' (not available)' : ''}</label>
      <button type="button" className="primary" data-testid="req-send" disabled={!text.trim()} onClick={send}>Send to drone team</button>
    </details>
    </>
  );
}

export function DronePanel() {
  const { drones, order, selectedId, simConnected, select } = useDroneStore();
  const events = useIncidentStore((s) => s.events);
  const link = useIncidentStore((s) => s.link);
  const offset = useIncidentStore((s) => s.clockOffsetMs);
  const now = useNow(1000) + offset;
  const ctx = { viewerConnected: link === 'connected', sourceConnected: simConnected };

  if (order.length === 0) {
    return (
      <section aria-label="Drones">
        <h2>Drones</h2>
        <p className="muted small" data-testid="drones-empty">No drones are connected to this incident.</p>
      </section>
    );
  }

  const drone: DroneState | undefined = selectedId ? drones[selectedId] : undefined;
  const times = drone ? Object.values(drone.attrs).map((a) => a.receivedAt) : [];
  const newest = times.length ? Math.max(...times) : undefined;
  const hb = drone?.attrs.heartbeat?.payload as { connected?: boolean } | undefined;
  const linkFresh = droneFreshness(newest, now, { ...ctx, sourceConnected: ctx.sourceConnected && hb?.connected !== false });
  const others = drone && !bug('known-fields-only') ? Object.keys(drone.attrs).filter((a) => !CORE.some((c) => c.attr === a) && !HIDDEN.has(a)).sort() : [];
  const warnings = drone ? events.filter((e) => e.type === 'drone.alert' && e.data.deviceId === drone.id).slice(-5).reverse() : [];

  const row = (attr: string, title: string, core: boolean) => {
    const a = drone!.attrs[attr];
    const f: { state: Freshness; ageMs: number | null } = a
      ? droneFreshness(a.receivedAt, now, ctx)
      : { state: freshnessOf(null, EXPECTED_INTERVAL_MS.telemetry), ageMs: null };
    return (
      <div key={attr} className="drone-row" data-testid="drone-row" data-attr={attr} data-state={f.state} data-core={core}>
        <div className="drone-row-head">
          <strong>{title}</strong>
          <FreshnessBadge state={f.state} ageMs={f.ageMs} what={title} />
        </div>
        {a ? <Fields attr={attr} payload={a.payload} /> : <p className="muted small">Not reported by this drone.</p>}
      </div>
    );
  };

  return (
    <section aria-label="Drones">
      <h2>Drones ({order.length})</h2>
      <div className="chips" role="tablist" aria-label="Choose a drone">
        {order.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={id === selectedId}
            className={`chip ${id === selectedId ? 'active' : ''}`}
            data-testid="drone-chip"
            data-drone-id={id}
            onClick={() => select(id)}
          >
            {drones[id].name}
          </button>
        ))}
      </div>
      {drone && (
        <div className="drone-card" data-testid="drone-card" data-drone-id={drone.id}>
          <div className="drone-card-head">
            <strong data-testid="drone-name">{drone.name}</strong>
            <span className="muted small">link</span>
            <span data-testid="drone-link">
              <FreshnessBadge state={linkFresh.state} ageMs={linkFresh.ageMs} what="telemetry link" />
            </span>
          </div>
          {CORE.map((c) =>
            c.attr === 'video' ? (
              <DroneVideo
                key={`video-${drone.id}`}
                droneId={drone.id}
                droneName={drone.name}
                payload={drone.attrs.video?.payload}
                viewerConnected={ctx.viewerConnected}
                sourceConnected={ctx.sourceConnected}
              />
            ) : (
              row(c.attr, c.title, true)
            ),
          )}
          {warnings.length > 0 && (
            <div className="drone-row" data-testid="drone-warnings">
              <div className="drone-row-head"><strong>Warnings</strong></div>
              <ul className="warnings">
                {warnings.map((w) => (
                  <li key={w.seq} data-level={String(w.data.level)}>
                    <time>{new Date(w.ts).toLocaleTimeString([], { hour12: false })}</time> {String(w.data.message ?? w.data.code)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {others.map((a) => row(a, a.replace(/_/g, ' '), false))}
        </div>
      )}
      <AskDroneTeam />
    </section>
  );
}
