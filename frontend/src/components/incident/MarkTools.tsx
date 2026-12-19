import { useMemo, useState } from 'react';
import { foldMarkers, MARKER_CATEGORIES, MARKER_LIMITS, type GeoPoint, type MarkerCategory, type MarkerKind } from '@cockpit/protocol';
import { incidentClient } from '../../incident/client';
import { parseCoords, useDraft } from '../../incident/draft';
import { useDroneStore } from '../../incident/drones';
import { bug } from '../../incident/flags';
import { useMyLocation } from '../../incident/myLocation';
import { useIncidentStore } from '../../incident/store';

const fmtPoint = (p: GeoPoint) => `${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)}`;

export function useMarkers() {
  const events = useIncidentStore((s) => s.events);
  const hidden = useIncidentStore((s) => s.hiddenMarkers);
  return useMemo(() => foldMarkers(events).filter((m) => !hidden.includes(m.id)), [events, hidden]);
}

export function MarkTools() {
  const d = useDraft();
  const mine = useMyLocation((s) => s.pos);
  const drones = useDroneStore();
  const pending = useIncidentStore((s) => s.pending).filter((p) => p.type.startsWith('marker.'));
  const markers = useMarkers();
  const [coords, setCoords] = useState('');
  const [error, setError] = useState('');
  const need = { point: 1, line: 2, area: 3 }[d.kind];
  const ready = d.points.length >= need && (d.editingId !== null || d.label.trim().length > 0);

  const selectedDronePos = (() => {
    const dr = drones.selectedId ? drones.drones[drones.selectedId] : undefined;
    return (dr?.attrs.global_position?.payload as { position?: GeoPoint } | undefined)?.position ?? null;
  })();

  function addCoords() {
    const pts = parseCoords(coords);
    if (!pts || pts.length === 0) return setError('Enter coordinates like 18.5613, 73.6944 (separate several with ;)');
    setError('');
    useDraft.setState((s) => ({ points: s.kind === 'point' ? [pts[0]] : [...s.points, ...pts] }));
    setCoords('');
  }

  function onImage(file: File | undefined) {
    if (!file) return d.set({ image: undefined });
    if (file.size > MARKER_LIMITS.imageBytes * 0.7) return setError('That image is too large (limit about 280 KB).');
    const r = new FileReader();
    r.onload = () => d.set({ image: String(r.result) });
    r.readAsDataURL(file);
  }

  function place() {
    setError('');
    if (d.editingId) {
      incidentClient.submit('marker.update', { markerId: d.editingId, points: d.points }, `Update ${d.label}`);
    } else {
      incidentClient.submit(
        'marker.add',
        { kind: d.kind, category: d.category, label: d.label.trim(), points: d.points, image: d.image, droneId: d.category === 'sighting' ? drones.selectedId ?? undefined : undefined },
        `Add ${d.category}: ${d.label.trim()}`,
      );
    }
    d.reset();
  }

  function remove(id: string, label: string) {
    if (bug('marker-remove-local')) return void useIncidentStore.getState().hideMarker(id); // defect: only hides it here
    incidentClient.submit('marker.remove', { markerId: id }, `Remove ${label}`);
  }

  return (
    <section aria-label="Mark on the map" className="tool">
      <h2>{d.editingId ? 'Change shape' : 'Mark on the map'}</h2>
      {!d.editingId && (
        <>
          <div className="seg" role="group" aria-label="Type">
            {(['point', 'line', 'area'] as MarkerKind[]).map((k) => (
              <button key={k} type="button" data-testid={`mark-kind-${k}`} aria-pressed={d.kind === k} className={d.kind === k ? 'active' : ''} onClick={() => d.set({ kind: k, points: k === 'point' ? d.points.slice(0, 1) : d.points })}>
                {k === 'point' ? 'Place' : k === 'line' ? 'Line' : 'Area'}
              </button>
            ))}
          </div>
          <label>
            What is it
            <select data-testid="mark-category" value={d.category} onChange={(e) => d.set({ category: e.target.value as MarkerCategory })}>
              {MARKER_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label>
            Label
            <input data-testid="mark-label" value={d.label} maxLength={MARKER_LIMITS.label} onChange={(e) => d.set({ label: e.target.value })} placeholder="Gas cylinder venting" />
          </label>
        </>
      )}
      <div className="where">
        <span className="muted small">Where ({d.points.length} of {need}{d.kind !== 'point' ? '+' : ''} set)</span>
        <div className="btnrow">
          <button type="button" data-testid="mark-pick" aria-pressed={d.picking} className={d.picking ? 'active' : ''} onClick={() => d.set({ picking: !d.picking })}>
            {d.picking ? 'Tap the map…' : 'Pick on map'}
          </button>
          <button type="button" data-testid="mark-use-me" disabled={!mine} onClick={() => mine && d.addPoint(mine)}>My location</button>
          <button type="button" data-testid="mark-use-drone" disabled={!selectedDronePos} onClick={() => selectedDronePos && d.addPoint({ latitude: selectedDronePos.latitude, longitude: selectedDronePos.longitude })}>
            Selected drone
          </button>
        </div>
        <div className="btnrow">
          <input data-testid="mark-coords" value={coords} onChange={(e) => setCoords(e.target.value)} placeholder="lat, lon" aria-label={bug('a11y-unlabeled') ? undefined : 'Coordinates'} />
          <button type="button" data-testid="mark-add-coords" onClick={addCoords}>Add</button>
        </div>
        {d.points.length > 0 && (
          <ol className="pts" data-testid="mark-points">
            {d.points.map((p, i) => <li key={i} data-lat={p.latitude} data-lon={p.longitude}>{fmtPoint(p)}</li>)}
          </ol>
        )}
      </div>
      {!d.editingId && (
        <label>
          Photo (optional)
          <input data-testid="mark-image" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => onImage(e.target.files?.[0])} />
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="btnrow">
        <button type="button" className="primary" data-testid="mark-submit" disabled={!ready} onClick={place}>
          {d.editingId ? 'Save new shape' : 'Place mark'}
        </button>
        <button type="button" onClick={() => { d.reset(); setCoords(''); }}>Clear</button>
      </div>

      <h2>On the map ({markers.length})</h2>
      <ul className="marks" data-testid="mark-list">
        {pending.map((p) => (
          <li key={p.id} className="mark pending" data-testid="mark-pending" data-status={p.status}>
            <span>{p.status === 'failed' ? `Failed: ${p.error}` : 'Sending…'} {p.label}</span>
            {p.status === 'failed' && <button type="button" onClick={() => incidentClient.retry(p.id)}>Retry</button>}
            {p.status === 'failed' && <button type="button" onClick={() => useIncidentStore.getState().removePending(p.id)}>Dismiss</button>}
          </li>
        ))}
        {markers.map((m) => (
          <li key={m.id} className="mark" data-testid="mark-item" data-marker-id={m.id} data-shape={m.kind} data-category={m.category} data-label={m.label}>
            <div>
              <strong>{m.label}</strong> <em className="tag">{m.category}</em>
              <div className="muted small">{m.kind} · {m.createdBy.name ?? 'system'} · {new Date(m.createdAt).toLocaleTimeString([], { hour12: false })}{m.updatedAt !== m.createdAt ? ' · edited' : ''}</div>
              {m.image && <img className="thumb" src={m.image} alt={`Photo: ${m.label}`} />}
            </div>
            <div className="btnrow">
              {m.kind !== 'point' && <button type="button" data-testid="mark-edit" onClick={() => d.set({ editingId: m.id, kind: m.kind, label: m.label, points: [...m.points], picking: true })}>Edit shape</button>}
              <button type="button" data-testid="mark-remove" onClick={() => remove(m.id, m.label)}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
