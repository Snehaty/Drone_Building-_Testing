import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Suspense, lazy } from 'react';
import { incidentClient } from '../incident/client';
import { formatElapsed, useNow } from '../incident/hooks';
import { clearSession, joinLink, loadSession } from '../incident/session';
import { useDroneStore } from '../incident/drones';
import { useIncidentStore } from '../incident/store';
import { DronePanel } from '../components/incident/DronePanel';
import { SituationCard } from '../components/incident/SituationCard';
import { EventFeed } from '../components/incident/EventFeed';
import { Roster } from '../components/incident/Roster';
import { Chat } from '../components/incident/Chat';
import { MarkTools } from '../components/incident/MarkTools';
import { MoveIncident } from '../components/incident/MoveIncident';
import { UrgentBanner } from '../components/incident/UrgentBanner';
import { useMyLocation } from '../incident/myLocation';
import { bug } from '../incident/flags';
import { DroneLinkChip } from '../components/incident/DroneLinkChip';
import { DroneAlertNotice } from '../components/incident/DroneAlertNotice';
import { TESTIDS } from '../testids';

const IncidentMap = lazy(() => import('../components/incident/IncidentMap').then((m) => ({ default: m.IncidentMap })));

const LOCATION_RESEND_MS = 5000;
type Tab = 'overview' | 'mark' | 'chat' | 'activity';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Drones & people' },
  { id: 'mark', label: 'Mark' },
  { id: 'chat', label: 'Chat' },
  { id: 'activity', label: 'Activity' },
];

export function RoomPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const session = loadSession(id);
  const incident = useIncidentStore((s) => s.incident);
  const link = useIncidentStore((s) => s.link);
  const offset = useIncidentStore((s) => s.clockOffsetMs);
  const now = useNow(1000);
  const [toast, setToast] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [sharing, setSharing] = useState(true);
  const [geoNote, setGeoNote] = useState('');
  const lastPos = useRef<{ latitude: number; longitude: number } | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const events = useIncidentStore((s) => s.events);
  const receipted = useRef(new Set<number>());
  const [readUpTo, setReadUpTo] = useState(0);

  useEffect(() => {
    if (!session) return;
    useIncidentStore.getState().reset();
    useDroneStore.getState().reset();
    incidentClient.connect(id, session.key);
    return () => {
      incidentClient.disconnect();
      useIncidentStore.getState().reset();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Share where I am: follow the device position and re-send at least every few seconds so others can tell I'm still here.
  useEffect(() => {
    if (!session || !sharing) return;
    if (!('geolocation' in navigator)) return void setGeoNote('Location is not available on this device.');
    const watch = navigator.geolocation.watchPosition(
      (p) => {
        lastPos.current = { latitude: p.coords.latitude, longitude: p.coords.longitude };
        useMyLocation.getState().set(lastPos.current);
        setGeoNote('');
      },
      () => setGeoNote('Location is off. Others cannot see where you are.'),
      { enableHighAccuracy: true, maximumAge: 2000 },
    );
    const send = () => {
      const pos = lastPos.current;
      if (pos && useIncidentStore.getState().link === 'connected') {
        void incidentClient.send('location', pos, crypto.randomUUID());
      }
    };
    const timer = setInterval(send, LOCATION_RESEND_MS);
    const first = setTimeout(send, 800);
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(timer);
      clearTimeout(first);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing, id]);

  // Tell the sender a message reached this device (once per message, whichever way it arrived).
  useEffect(() => {
    if (!session) return;
    for (const e of events) {
      if (e.type !== 'chat.message' || e.actorId === session.participantId || receipted.current.has(e.seq)) continue;
      receipted.current.add(e.seq);
      void incidentClient.send('receipt', { seq: e.seq });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  const lastChatSeq = [...events].reverse().find((e) => e.type === 'chat.message')?.seq ?? 0;
  useEffect(() => {
    if (tab === 'chat') setReadUpTo(lastChatSeq);
  }, [tab, lastChatSeq]);
  const unread = events.filter((e) => e.type === 'chat.message' && e.seq > readUpTo && e.actorId !== session?.participantId).length;

  if (!session) return <Navigate to={`/i/${id}`} replace />;

  const ended = incident?.status === 'ended';
  const elapsed = incident ? (ended && incident.endedAt ? incident.endedAt : now + offset) - incident.startedAt : 0;

  async function end() {
    const r = await incidentClient.send('end');
    setConfirmEnd(false);
    setToast(r.ok ? 'Incident ended' : `Could not end: ${r.error}`);
  }

  async function leave() {
    await incidentClient.send('leave');
    clearSession(id);
    nav('/');
  }

  const invite = session.joinToken ? joinLink(id, session.joinToken) : '';

  return (
    <div className={`room ${bug('phone-overflow') ? 'bug-phone-overflow' : ''}`}>
      <header className="room-top">
        <div className="room-title">
          <strong data-testid={TESTIDS.roomTitle}>{incident?.name ?? 'Connecting…'}</strong>
          <span className={`pill pill-${ended ? 'ended' : 'active'}`} data-testid={TESTIDS.roomStatus} data-status={incident?.status ?? 'unknown'}>
            {incident ? (ended ? 'Ended' : 'Active') : '…'}
          </span>
          {!ended && <DroneLinkChip viewerConnected={link === 'connected'} />}
          <span className="timer" data-testid={TESTIDS.roomTimer} data-ms={Math.max(0, Math.round(elapsed))}>
            {incident ? formatElapsed(elapsed) : '--:--'}
          </span>
        </div>
        <div className="room-actions">
          {session.isOwner && !ended && (
            <button type="button" data-testid={TESTIDS.inviteBtn} onClick={() => setShowInvite((v) => !v)}>
              Invite
            </button>
          )}
          {session.isOwner && !ended && !confirmEnd && (
            <button type="button" className="danger" data-testid={TESTIDS.endIncident} onClick={() => setConfirmEnd(true)}>
              End incident
            </button>
          )}
          {session.isOwner && !ended && confirmEnd && (
            <>
              <button type="button" className="danger" data-testid="end-confirm" onClick={end}>
                Yes, end it for everyone
              </button>
              <button type="button" onClick={() => setConfirmEnd(false)}>Cancel</button>
            </>
          )}
          {!session.isOwner && !ended && (
            <button type="button" data-testid={TESTIDS.leaveIncident} onClick={leave}>
              Leave
            </button>
          )}
          {ended && <Link to={`/review/${id}`} data-testid="open-record">Open the record</Link>}
          {ended && <Link to="/">Home</Link>}
        </div>
      </header>

      <div className="banners">
      {!ended && <DroneAlertNotice />}

      {link !== 'connected' && (
        <div className={`banner banner-${link}`} role="status" data-testid={TESTIDS.linkBanner} data-link={link}>
          {link === 'ended'
            ? 'This incident has ended. Live access is closed.'
            : link === 'denied'
              ? 'Access denied. Ask the incident owner for a new link.'
              : 'Connection lost. What you see may be out of date. Reconnecting…'}
        </div>
      )}
      {showInvite && invite && (
        <div className="invite">
          Share this private link with anyone who should join:
          <input readOnly aria-label="Invite link" value={invite} data-testid={TESTIDS.inviteLink} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}
      </div>
      {toast && (
        <div className="toast" role="status" onAnimationEnd={() => setToast('')}>
          {toast}
        </div>
      )}

      <main className="room-map">
        <Suspense fallback={<div className="map-loading">Loading map…</div>}>
          <IncidentMap myId={session.participantId} />
        </Suspense>
      </main>

      <UrgentBanner myId={session.participantId} />
      <aside className="room-side">
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} data-testid={`tab-${t.id}`} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === 'chat' && unread > 0 && <span className="badge-count" data-testid="chat-unread">{unread}</span>}
            </button>
          ))}
        </div>
        {tab === 'overview' && (
          <>
            <label className="share-toggle">
              <input type="checkbox" checked={sharing} onChange={(e) => setSharing(e.target.checked)} /> Share my location
            </label>
            {geoNote && <p className="muted small">{geoNote}</p>}
            <SituationCard myId={session.participantId} />
            <DronePanel />
            <Roster myId={session.participantId} />
          </>
        )}
        {tab === 'mark' && <MarkTools />}
        {tab === 'mark' && session.isOwner && !ended && <MoveIncident />}
        {tab === 'chat' && <Chat myId={session.participantId} />}
        {tab === 'activity' && <EventFeed />}
      </aside>
    </div>
  );
}
