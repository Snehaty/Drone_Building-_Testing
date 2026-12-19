import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { bug, loadFlags } from '../incident/flags';
import { loadSession, saveSession } from '../incident/session';
import { TESTIDS } from '../testids';

interface Preview {
  id: string;
  name: string;
  status: 'active' | 'ended';
}

export function JoinPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const nav = useNavigate();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [name, setName] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  // One id per page load: the server treats a repeat of the same id as the same join.
  const requestId = useRef(crypto.randomUUID());

  useEffect(() => {
    void loadFlags();
    if (loadSession(id)) return void nav(`/room/${id}`, { replace: true }); // already in: resume as the same person
    apiFetch<Preview>(`/api/incidents/${id}/preview?t=${encodeURIComponent(token)}`)
      .then(setPreview)
      .catch((e: Error) => setError(e.message));
  }, [id, token, nav]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const sloppy = bug('join-button-enabled');
    if (joining && !sloppy) return;
    setJoining(true);
    setError('');
    try {
      const r = await apiFetch<{ participant: { id: string; name: string; key: string; isOwner: boolean } }>(
        `/api/incidents/${id}/join`,
        {
          method: 'POST',
          body: { token, name, requestId: sloppy ? crypto.randomUUID() : requestId.current },
        },
      );
      saveSession({ incidentId: id, participantId: r.participant.id, key: r.participant.key, name: r.participant.name, isOwner: false });
      nav(`/room/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setJoining(false);
    }
  }

  const ended = preview?.status === 'ended';
  return (
    <div className="page-center">
      <form className="card" onSubmit={submit}>
        <h1>{preview ? `Join: ${preview.name}` : 'Join an incident'}</h1>
        {error && !preview && (
          <p className="error" role="alert" data-testid={TESTIDS.joinError}>
            {error === 'invalid access link' ? 'This link is not valid. Ask the incident owner for a new one.' : error}
          </p>
        )}
        {ended && <p className="error" role="alert" data-testid={TESTIDS.joinError}>This incident has ended.</p>}
        {preview && !ended && (
          <>
            <p className="muted">Enter your name. That is all you need.</p>
            <label>
              Your name
              <input data-testid={TESTIDS.joinName} value={name} onChange={(e) => setName(e.target.value)} placeholder="Chief Rao (Fire)" required maxLength={40} autoFocus />
            </label>
            {error && <p className="error" role="alert" data-testid={TESTIDS.joinError}>{error}</p>}
            <button
              className="primary"
              type="submit"
              data-testid={TESTIDS.joinSubmit}
              disabled={joining && !bug('join-button-enabled')}
            >
              {joining ? 'Joining…' : 'Join incident'}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
