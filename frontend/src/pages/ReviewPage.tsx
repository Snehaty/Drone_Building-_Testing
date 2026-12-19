import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { IncidentEvent, IncidentSnapshot } from '@cockpit/protocol';
import { apiFetch } from '../api/client';
import { describeEvent } from '../components/incident/EventFeed';
import { formatElapsed } from '../incident/hooks';
import { categoryOf, integrityIssues, keyMoments, stateAt, stats, verifySeal, whoKnew, type Category, type Knowledge } from '../incident/replay';
import { loadSession } from '../incident/session';

const ReplayMap = lazy(() => import('../components/incident/ReplayMap').then((m) => ({ default: m.ReplayMap })));

type Tab = 'timeline' | 'moments' | 'people' | 'summary';
const CATS: { id: Category; label: string }[] = [
  { id: 'people', label: 'People' },
  { id: 'drones', label: 'Drones' },
  { id: 'marks', label: 'Marks' },
  { id: 'messages', label: 'Messages' },
  { id: 'system', label: 'Incident' },
];
const KNOW: Record<Knowledge, string> = {
  present: 'Was connected, saw it live',
  offline: 'Was disconnected, saw it on reconnecting',
  'joined-later': 'Had not joined yet, saw it in the catch-up',
  'left-before': 'Had already left',
  addressed: 'Sent to them',
  'not-addressed': 'Not addressed to them',
};
const clock = (ts: number) => new Date(ts).toLocaleTimeString([], { hour12: false });
const when = (ts: number) => new Date(ts).toLocaleString([], { hour12: false });

export function ReviewPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const session = loadSession(id);
  const key = params.get('k') ?? session?.reviewToken ?? session?.key ?? '';
  const [snap, setSnap] = useState<IncidentSnapshot | null>(null);
  const [error, setError] = useState('');
  const [seal, setSeal] = useState<string>('checking');
  const [cursor, setCursor] = useState(0);
  const [tab, setTab] = useState<Tab>('timeline');
  const [cats, setCats] = useState<Category[]>(['people', 'drones', 'marks', 'messages', 'system']);
  const [movement, setMovement] = useState(false);
  const [who, setWho] = useState('');
  const [q, setQ] = useState('');
  const [playing, setPlaying] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    apiFetch<IncidentSnapshot>(`/api/incidents/${id}/record`, { headers: { 'x-review-token': key } })
      .then((s) => {
        setSnap(s);
        setCursor(s.events[s.events.length - 1]?.seq ?? 0);
        void verifySeal(s.events).then(setSeal);
      })
      .catch((e: Error) => setError(e.message));
  }, [id, key]);

  const events = snap?.events ?? [];
  const last = events[events.length - 1]?.seq ?? 0;
  const state = useMemo(() => stateAt(events, cursor), [events, cursor]);
  const st = useMemo(() => stats(events), [events]);
  const issues = useMemo(() => integrityIssues(events), [events]);
  const moments = useMemo(() => keyMoments(events), [events]);
  const people = useMemo(() => stateAt(events, last).participants, [events, last]);
  const selected = events.find((e) => e.seq === cursor);
  const knew = useMemo(() => (selected ? whoKnew(events, selected.seq) : []), [events, selected]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setCursor((c) => (c >= last ? (setPlaying(false), c) : c + 1)), 250);
    return () => clearInterval(t);
  }, [playing, last]);

  const shown = events.filter((e) => {
    const c = categoryOf(e);
    if (c === 'movement' ? !movement : !cats.includes(c)) return false;
    if (who && e.actorId !== who) return false;
    if (q && !`${describeEvent(e)} ${JSON.stringify(e.data)}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });

  if (error) {
    return (
      <div className="page-center"><div className="card"><h1>Record not available</h1><p className="error" role="alert" data-testid="review-error">{error}</p><Link to="/">Home</Link></div></div>
    );
  }
  if (!snap) return <div className="page-center"><p className="muted">Loading the record…</p></div>;

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${snap.incident.name.replace(/\W+/g, '-')}-record.json`; a.click();
    URL.revokeObjectURL(url);
  };
  const jump = (seq: number) => { setPlaying(false); setCursor(seq); };

  return (
    <div className="review" data-testid="review">
      <header className="review-top">
        <div>
          <strong data-testid="review-title">{snap.incident.name}</strong>{' '}
          <span className={`pill pill-${snap.incident.status}`} data-testid="review-status">{snap.incident.status === 'ended' ? 'Closed record' : 'Still running'}</span>
          <div className="muted small" data-testid="review-times">
            {when(st.start)}{st.end ? ` → ${when(st.end)}` : ''} · {formatElapsed(st.durationMs)} · {people.length} people · {st.total} events
          </div>
        </div>
        <div className="room-actions">
          <span className={`seal seal-${seal}`} data-testid="review-seal" data-state={seal} title="The record was fingerprinted when the incident ended. This recomputes it here.">
            {seal === 'ok' ? '✓ Record sealed, unchanged' : seal === 'mismatch' ? '✗ Record does not match its seal' : seal === 'partial' ? 'Partial view, seal cannot be checked' : seal === 'none' ? 'Not sealed yet (incident still running)' : 'Checking seal…'}
          </span>
          <button type="button" onClick={download} data-testid="review-download">Download</button>
          <button type="button" onClick={() => window.print()}>Print</button>
        </div>
      </header>
      {issues.length > 0 && (
        <div className="banner banner-ended" role="alert" data-testid="review-issues">
          <strong>Problems found in this record:</strong>
          <ul>{issues.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      )}

      <main className="review-map">
        <Suspense fallback={<div className="map-loading">Loading map…</div>}>
          <ReplayMap state={state} site={snap.incident.location} events={events} />
        </Suspense>
      </main>

      <div className="review-scrub" data-testid="review-scrub">
        <button type="button" onClick={() => { if (cursor >= last) setCursor(0); setPlaying((p) => !p); }} data-testid="review-play">{playing ? 'Pause' : 'Play'}</button>
        <input type="range" min={0} max={last} value={cursor} aria-label="Point in the incident" data-testid="review-slider" onChange={(e) => jump(Number(e.target.value))} />
        <span className="muted small" data-testid="review-cursor" data-seq={cursor}>{cursor === 0 ? 'Before it began' : `${clock(state.ts)} · event ${cursor} of ${last} · ${formatElapsed(state.ts - st.start)} in`}</span>
      </div>

      <aside className="review-side">
        <div className="tabs" role="tablist">
          {(['timeline', 'moments', 'people', 'summary'] as Tab[]).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} data-testid={`review-tab-${t}`} onClick={() => setTab(t)}>
              {t === 'moments' ? 'Key moments' : t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>

        {tab === 'timeline' && (
          <section>
            <div className="chips" role="group" aria-label="Show">
              {CATS.map((c) => (
                <button key={c.id} type="button" aria-pressed={cats.includes(c.id)} className={`chip ${cats.includes(c.id) ? 'active' : ''}`} data-testid={`review-filter-${c.id}`} onClick={() => setCats((cur) => (cur.includes(c.id) ? cur.filter((x) => x !== c.id) : [...cur, c.id]))}>{c.label}</button>
              ))}
              <button type="button" aria-pressed={movement} className={`chip ${movement ? 'active' : ''}`} data-testid="review-filter-movement" onClick={() => setMovement((m) => !m)}>Movement</button>
            </div>
            <div className="btnrow">
              <select aria-label="Person" data-testid="review-who" value={who} onChange={(e) => setWho(e.target.value)}>
                <option value="">Everyone</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input aria-label="Search" data-testid="review-search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <ol className="timeline" ref={listRef} data-testid="review-timeline">
              {shown.map((e) => (
                <li key={e.seq} className={e.seq === cursor ? 'sel' : e.seq > cursor ? 'future' : ''} data-testid="review-event" data-seq={e.seq} data-type={e.type} data-ts={e.ts} data-actor={e.actorName ?? ''}>
                  <button type="button" onClick={() => jump(e.seq)}>
                    <time>{clock(e.ts)}</time> {describeEvent(e)}{e.to ? ' 🔒' : ''}
                  </button>
                </li>
              ))}
              {shown.length === 0 && <li className="muted">Nothing matches.</li>}
            </ol>
          </section>
        )}

        {tab === 'moments' && (
          <ol className="timeline" data-testid="review-moments">
            {moments.map((e) => (
              <li key={e.seq} className={e.seq === cursor ? 'sel' : ''} data-testid="review-moment" data-seq={e.seq} data-type={e.type}>
                <button type="button" onClick={() => { jump(e.seq); setTab('people'); }}><time>{clock(e.ts)}</time> {describeEvent(e)}</button>
              </li>
            ))}
          </ol>
        )}

        {tab === 'people' && (
          <section>
            {selected ? (
              <div className="know" data-testid="review-knew" data-seq={selected.seq}>
                <h2>Who knew, at {clock(selected.ts)}</h2>
                <p className="small">{describeEvent(selected)}</p>
                <ul>
                  {knew.map((w) => (
                    <li key={w.id} data-testid="review-knew-row" data-name={w.name} data-state={w.state}>
                      <strong>{w.name}</strong>: {KNOW[w.state]}{w.at ? ` (${clock(w.at)})` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ) : <p className="muted">Pick an event on the timeline.</p>}
            <h2>Everyone who took part</h2>
            <ul className="roster">
              {people.map((p) => (
                <li key={p.id} className="roster-row" data-testid="review-person" data-name={p.name}>
                  <span className="roster-name">{p.name}{p.isOwner ? <em className="tag">owner</em> : null}</span>
                  <span className="muted small">in {clock(p.joinedAt)}{p.leftAt ? `, left ${clock(p.leftAt)}` : ''}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === 'summary' && (
          <section data-testid="review-summary">
            <h2>Summary</h2>
            <dl className="fields">
              <div className="field"><dt>Started</dt><dd>{when(st.start)}</dd></div>
              <div className="field"><dt>Ended</dt><dd>{st.end ? when(st.end) : '—'}</dd></div>
              <div className="field"><dt>Duration</dt><dd>{formatElapsed(st.durationMs)}</dd></div>
              <div className="field"><dt>People</dt><dd data-testid="sum-people">{people.length}</dd></div>
              {(Object.keys(st.counts) as Category[]).map((c) => <div className="field" key={c}><dt>{c}</dt><dd data-testid={`sum-${c}`}>{st.counts[c]}</dd></div>)}
            </dl>
          </section>
        )}
      </aside>
    </div>
  );
}
