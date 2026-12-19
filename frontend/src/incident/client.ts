import { io, type Socket } from 'socket.io-client';
import { INCIDENT_CLIENT_EVENTS, INCIDENT_NAMESPACE, INCIDENT_SERVER_EVENTS } from '@cockpit/protocol';
import type { DroneFeed, IncidentEvent, IncidentSnapshot, TelemetryBatch } from '@cockpit/protocol';
import { config } from '../config';
import { useDroneStore } from './drones';
import { useIncidentStore, type Pending } from './store';
import { bug } from './flags';

export interface CommandResult {
  ok: boolean;
  error?: string;
  event?: IncidentEvent;
}

const ACK_TIMEOUT_MS = 5000;

/** One connection to one incident. Reconnects by itself and resumes from the last event it applied. */
export class IncidentClient {
  private socket: Socket | null = null;
  private wasConnected = false;
  private pumping = false;
  private retryTimer: ReturnType<typeof setInterval> | null = null;

  connect(incidentId: string, participantKey: string): void {
    this.disconnect();
    const store = useIncidentStore.getState();
    store.setLink('connecting');
    const socket = io(`${config.apiUrl}${INCIDENT_NAMESPACE}`, {
      // Evaluated on every (re)connect, so a reconnect asks only for what was missed.
      auth: (cb) => cb({ incidentId, participantKey, lastSeq: useIncidentStore.getState().lastSeq }),
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    this.socket = socket;
    this.retryTimer = setInterval(() => void this.pump(), 3000);

    socket.on('connect', () => {
      const st = useIncidentStore.getState();
      // Injected defect: work done while offline is thrown away when the connection comes back.
      if (this.wasConnected && bug('outbox-drop')) st.clearPending();
      this.wasConnected = true;
      st.setLink('connected');
      void this.pump();
    });
    socket.on(INCIDENT_SERVER_EVENTS.RECEIPT, (r: { seq: number; by: string }) => useIncidentStore.getState().applyReceipt(r.seq, r.by));
    socket.on(INCIDENT_SERVER_EVENTS.SNAPSHOT, (s: IncidentSnapshot) => useIncidentStore.getState().applySnapshot(s));
    socket.on(INCIDENT_SERVER_EVENTS.EVENT, (e: IncidentEvent) => {
      useIncidentStore.getState().applyEvent(e);
      if (useIncidentStore.getState().needsResync) this.resync();
    });
    socket.on(INCIDENT_SERVER_EVENTS.DRONES, (f: DroneFeed) => useDroneStore.getState().applyFeed(f));
    socket.on(INCIDENT_SERVER_EVENTS.TELEMETRY, (b: TelemetryBatch) => useDroneStore.getState().applyBatch(b));
    socket.on(INCIDENT_SERVER_EVENTS.CLOSED, () => {
      useIncidentStore.getState().setLink('ended');
    });
    socket.on('connect_error', (err: Error) => {
      if (err.message === 'incident ended') {
        useIncidentStore.getState().setLink('ended');
        socket.disconnect();
      } else if (err.message === 'unauthorized') {
        useIncidentStore.getState().setLink('denied');
        socket.disconnect();
      } else {
        useIncidentStore.getState().setLink('reconnecting');
        // A refused handshake leaves the socket inactive and socket.io will not retry by itself.
        if (!socket.active) setTimeout(() => this.socket === socket && !socket.connected && socket.connect(), 2000);
      }
    });
    socket.on('disconnect', (reason: string) => {
      if (useIncidentStore.getState().link === 'ended' || reason === 'io client disconnect') return;
      useIncidentStore.getState().setLink('reconnecting');
      // socket.io does not retry after a server-side disconnect; do it ourselves.
      if (reason === 'io server disconnect') setTimeout(() => this.socket === socket && socket.connect(), 1000);
    });
  }

  /** Drop and re-open so the server sends the part of the record we are missing. */
  private lastResync = 0;
  private resync(): void {
    const s = this.socket;
    if (!s || (!bug('reconnect-storm') && Date.now() - this.lastResync < 1500)) return; // never loop: at most one resync per 1.5 s
    this.lastResync = Date.now();
    s.disconnect();
    s.connect();
  }

  send(type: string, data?: Record<string, unknown>, clientMsgId?: string): Promise<CommandResult> {
    const s = this.socket;
    if (!s?.connected) return Promise.resolve({ ok: false, error: 'not connected' });
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, error: 'timed out' }), ACK_TIMEOUT_MS);
      s.emit(INCIDENT_CLIENT_EVENTS.COMMAND, { type, data, clientMsgId }, (r: CommandResult) => {
        clearTimeout(timer);
        resolve(r);
      });
    });
  }

  /**
   * Do something that must not be lost or doubled. It is kept in the outbox with an id, sent when connected,
   * and re-sent with the SAME id until the server confirms, so a flaky network can neither drop nor repeat it.
   */
  submit(type: string, data: Record<string, unknown>, label: string): string {
    const id = crypto.randomUUID();
    useIncidentStore.getState().addPending({ id, type, data, label, status: 'sending' });
    void this.pump();
    return id;
  }

  retry(id: string): void {
    useIncidentStore.getState().patchPending(id, { status: 'sending', error: undefined });
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      for (;;) {
        const next = useIncidentStore.getState().pending.find((p: Pending) => p.status === 'sending');
        if (!next || !this.socket?.connected) return;
        const r = await this.send(next.type, next.data, next.id);
        const st = useIncidentStore.getState();
        if (r.ok) st.removePending(next.id);
        else if (r.error === 'timed out' || r.error === 'not connected') return; // keep it; try again later with the same id
        else st.patchPending(next.id, { status: 'failed', error: r.error });
      }
    } finally {
      this.pumping = false;
    }
  }

  disconnect(): void {
    if (this.retryTimer) clearInterval(this.retryTimer);
    this.retryTimer = null;
    this.wasConnected = false;
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

export const incidentClient = new IncidentClient();
