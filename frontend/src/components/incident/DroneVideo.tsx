import { EXPECTED_INTERVAL_MS, freshnessOf } from '@cockpit/protocol';
import { useEffect, useRef, useState } from 'react';
import { bug } from '../../incident/flags';
import { useNow } from '../../incident/hooks';
import { playWhep, type WhepState } from '../whep';
import { FreshnessBadge } from './FreshnessBadge';
import { Fields } from './Fields';

interface Props {
  droneId: string;
  droneName: string;
  /** The drone's latest `video` attribute: `{ enabled, url }`, or undefined if it never reported one. */
  payload: unknown;
  viewerConnected: boolean;
  sourceConnected: boolean;
}

/**
 * The drone's live video. How fresh it is comes from whether frames are actually arriving
 * (§8.1: video interval 1 s), not from whether a connection exists: a frozen picture on a
 * "connected" stream must never be labelled Live.
 */
export function DroneVideo({ droneId, droneName, payload, viewerConnected, sourceConnected }: Props) {
  const p = (payload ?? {}) as { enabled?: boolean; url?: string };
  const url = p.enabled === true && p.url ? p.url : undefined;
  const ref = useRef<HTMLVideoElement>(null);
  const lastFrameAt = useRef<number | null>(null);
  const frames = useRef(0);
  const [conn, setConn] = useState<WhepState>('connecting');
  const now = useNow(500);

  const [epoch, setEpoch] = useState(0);
  const mountedAt = useRef(Date.now());
  const lastReconnect = useRef(Date.now());

  // A different stream starts a fresh frame history; a reconnect to the same stream keeps it.
  useEffect(() => {
    lastFrameAt.current = null;
    frames.current = 0;
    mountedAt.current = Date.now();
  }, [url, droneId]);

  useEffect(() => {
    const el = ref.current;
    if (!url || !el) return;
    lastReconnect.current = Date.now();
    const stop = playWhep(url, el, setConn);
    // Count real frames. requestVideoFrameCallback fires once per painted frame.
    let cancelled = false;
    const onFrame = () => {
      if (cancelled) return;
      lastFrameAt.current = Date.now();
      frames.current += 1;
      el.requestVideoFrameCallback(onFrame);
    };
    el.requestVideoFrameCallback(onFrame);
    return () => {
      cancelled = true;
      stop();
    };
  }, [url, droneId, epoch]);

  // Watchdog: a connection that says "playing" but delivers no frames is not playing. Start over.
  useEffect(() => {
    if (!url) return;
    const lastSign = Math.max(lastFrameAt.current ?? 0, mountedAt.current, lastReconnect.current);
    if (now - lastSign > 7000) setEpoch((e) => e + 1);
  }, [now, url]);

  const ageMs = lastFrameAt.current === null ? null : now - lastFrameAt.current;
  const connected = viewerConnected && sourceConnected;
  let state = url ? freshnessOf(ageMs, EXPECTED_INTERVAL_MS.video, { connected: connected ? undefined : false }) : freshnessOf(null, EXPECTED_INTERVAL_MS.video);
  // Injected defect: judge the picture by the connection, not by frames, so a frozen stream still says Live.
  if (url && bug('video-live-when-frozen') && connected) state = 'live';

  return (
    <div className="drone-row" data-testid="drone-row" data-attr="video" data-state={state} data-core="true">
      <div className="drone-row-head">
        <strong>Video</strong>
        <FreshnessBadge state={state} ageMs={ageMs} what="Video" />
      </div>
      {url ? (
        <video
          ref={ref}
          className="drone-video"
          data-testid="video-player"
          data-drone-id={droneId}
          data-src={url}
          data-conn={conn}
          data-frames={frames.current}
          aria-label={`Live video from ${droneName}`}
          autoPlay
          muted
          playsInline
        />
      ) : (
        <p className="muted small" data-testid="video-off">No video from this drone.</p>
      )}
      {payload !== undefined && <Fields attr="video" payload={payload} />}
    </div>
  );
}
