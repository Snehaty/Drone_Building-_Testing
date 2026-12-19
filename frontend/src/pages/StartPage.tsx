import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { saveSession } from '../incident/session';
import { TESTIDS } from '../testids';

interface StartResponse {
  incident: { id: string };
  joinToken: string;
  reviewToken: string;
  participant: { id: string; name: string; isOwner: boolean; key: string };
}

const FALLBACK = { latitude: 18.5613, longitude: 73.6944 };

export function StartPage() {
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [lat, setLat] = useState(String(FALLBACK.latitude));
  const [lon, setLon] = useState(String(FALLBACK.longitude));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Default the incident site to where the drones are.
  useEffect(() => {
    apiFetch<{ drones: Record<string, { latitude: number; longitude: number }> }>('/api/control/state')
      .then((s) => {
        const d = Object.values(s.drones)[0];
        if (d) {
          setLat(d.latitude.toFixed(5));
          setLon(d.longitude.toFixed(5));
        }
      })
      .catch(() => undefined);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await apiFetch<StartResponse>('/api/incidents', {
        method: 'POST',
        body: { name, ownerName, location: { latitude: Number(lat), longitude: Number(lon) } },
      });
      saveSession({
        incidentId: r.incident.id,
        participantId: r.participant.id,
        key: r.participant.key,
        name: r.participant.name,
        isOwner: true,
        joinToken: r.joinToken,
        reviewToken: r.reviewToken,
      });
      nav(`/room/${r.incident.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="page-center">
      <form className="card" onSubmit={submit} data-testid={TESTIDS.startForm}>
        <h1>Start a live incident</h1>
        <p className="muted">You get a private link to bring anyone in. No accounts, nothing to install.</p>
        <label>
          Incident name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Warehouse 4 fire" required maxLength={40} />
        </label>
        <label>
          Your name
          <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Asha (ops centre)" required maxLength={40} />
        </label>
        <div className="row">
          <label>
            Latitude
            <input value={lat} onChange={(e) => setLat(e.target.value)} inputMode="decimal" required />
          </label>
          <label>
            Longitude
            <input value={lon} onChange={(e) => setLon(e.target.value)} inputMode="decimal" required />
          </label>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" type="submit" disabled={busy} data-testid={TESTIDS.startSubmit}>
          {busy ? 'Starting…' : 'Start incident'}
        </button>
        <p className="muted small">
          <Link to="/cockpit">Open the drone Cockpit</Link>
        </p>
      </form>
    </div>
  );
}
