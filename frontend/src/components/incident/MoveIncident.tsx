import { useState } from 'react';
import { incidentClient } from '../../incident/client';
import { parseCoords } from '../../incident/draft';
import { useIncidentStore } from '../../incident/store';

/** Owner only: the incident itself can move (the fire spreads, the command post relocates). Everyone's map follows. */
export function MoveIncident() {
  const loc = useIncidentStore((s) => s.incident?.location);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  function move() {
    const pts = parseCoords(text);
    if (!pts || pts.length !== 1) return setError('Enter one place like 18.5613, 73.6944');
    setError('');
    incidentClient.submit('incident.move', { latitude: pts[0].latitude, longitude: pts[0].longitude }, 'Move the incident');
    setText('');
  }
  return (
    <section aria-label="Move the incident" className="tool">
      <h2>Incident location</h2>
      <p className="muted small" data-testid="incident-location" data-lat={loc?.latitude} data-lon={loc?.longitude}>
        Now at {loc ? `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}` : '…'}. Move it if the incident has moved; everyone's map follows.
      </p>
      <div className="coords">
        <input data-testid="incident-move-coords" value={text} onChange={(e) => setText(e.target.value)} placeholder="lat, lon" aria-label="New incident location" />
        <button type="button" data-testid="incident-move-submit" disabled={!text.trim()} onClick={move}>Move incident</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
