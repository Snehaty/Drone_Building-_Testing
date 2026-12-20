import { create } from 'zustand';
import type { IncidentEvent, IncidentSnapshot, IncidentSummary, ParticipantInfo } from '@cockpit/protocol';
import { bug } from './flags';

/** Something the user did that the server has not confirmed yet. Kept so it is never lost or doubled. */
export interface Pending {
  id: string;
  type: string;
  data: Record<string, unknown>;
  label: string;
  status: 'sending' | 'failed';
  error?: string;
}

export type LinkStatus = 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'denied';

export interface IncidentState {
  incident: IncidentSummary | null;
  participants: ParticipantInfo[];
  events: IncidentEvent[];
  lastSeq: number;
  /** serverTime - Date.now() at the last snapshot; keeps the timer right even if this device's clock is off. */
  clockOffsetMs: number;
  link: LinkStatus;
  /** Set when events arrive with a gap, so the client can ask for a fresh snapshot. */
  needsResync: boolean;
  /** Messages I sent: seq -> who has received them. */
  receipts: Record<number, string[]>;
  pending: Pending[];
  /** Marks hidden on this screen only. */
  hiddenMarkers: string[];
  applyReceipt: (seq: number, by: string) => void;
  addPending: (p: Pending) => void;
  patchPending: (id: string, patch: Partial<Pending>) => void;
  removePending: (id: string) => void;
  clearPending: () => void;
  hideMarker: (id: string) => void;
  applySnapshot: (s: IncidentSnapshot) => void;
  applyEvent: (e: IncidentEvent) => void;
  setLink: (l: LinkStatus) => void;
  reset: () => void;
}

/** Pure reducer for one event on the participant list. Exported for tests. */
export function reduceParticipants(list: ParticipantInfo[], e: IncidentEvent): ParticipantInfo[] {
  const id = e.actorId;
  if (!id) return list;
  const patch = (fn: (p: ParticipantInfo) => ParticipantInfo) => list.map((p) => (p.id === id ? fn(p) : p));
  switch (e.type) {
    case 'participant.joined':
      if (list.some((p) => p.id === id)) return list;
      return [
        ...list,
        {
          id,
          name: e.actorName ?? 'Unknown',
          isOwner: Boolean(e.data.isOwner),
          joinedAt: e.ts,
          leftAt: null,
          connected: false,
          lastSeenAt: e.ts,
          location: null,
        },
      ];
    case 'participant.left':
      return patch((p) => ({ ...p, leftAt: e.ts, connected: false }));
    case 'participant.connected':
      return patch((p) => ({ ...p, connected: true, lastSeenAt: e.ts }));
    case 'participant.disconnected':
      return patch((p) => ({ ...p, connected: false, lastSeenAt: e.ts }));
    case 'participant.location': {
      const { latitude, longitude } = e.data as { latitude: number; longitude: number };
      return patch((p) => ({ ...p, location: { latitude, longitude, updatedAt: e.ts }, lastSeenAt: e.ts }));
    }
    default:
      return list;
  }
}

const empty = {
  incident: null,
  participants: [],
  events: [],
  lastSeq: 0,
  clockOffsetMs: 0,
  link: 'connecting' as LinkStatus,
  needsResync: false,
  receipts: {} as Record<number, string[]>,
  pending: [] as Pending[],
  hiddenMarkers: [] as string[],
};

export const useIncidentStore = create<IncidentState>((set, get) => ({
  ...empty,

  applySnapshot(s) {
    const prev = get();
    // Start over if this is a different incident, or if the server's record is *behind* ours
    // (it restarted and lost its tail): our old events would otherwise block every new one.
    const fresh = prev.lastSeq === 0 || s.incident.id !== prev.incident?.id || s.lastSeq < prev.lastSeq;
    const have = new Set(fresh ? [] : prev.events.map((e) => e.seq));
    const merged = fresh ? s.events : [...prev.events, ...s.events.filter((e) => !have.has(e.seq))];
    set({
      incident: s.incident,
      participants: s.participants,
      events: merged,
      lastSeq: Math.max(s.lastSeq, fresh ? 0 : prev.lastSeq),
      clockOffsetMs: s.serverTime - Date.now(),
      needsResync: false,
      receipts: fresh ? (s.receipts ?? {}) : { ...prev.receipts, ...(s.receipts ?? {}) },
    });
  },

  applyReceipt(seq, by) {
    set((st) => {
      const cur = st.receipts[seq] ?? [];
      return cur.includes(by) ? st : { receipts: { ...st.receipts, [seq]: [...cur, by] } };
    });
  },
  addPending(p) {
    set((st) => ({ pending: [...st.pending, p] }));
  },
  patchPending(id, patch) {
    set((st) => ({ pending: st.pending.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  },
  removePending(id) {
    set((st) => ({ pending: st.pending.filter((p) => p.id !== id) }));
  },
  clearPending() {
    set({ pending: [] });
  },
  hideMarker(id) {
    set((st) => ({ hiddenMarkers: [...st.hiddenMarkers, id] }));
  },

  applyEvent(e) {
    const { lastSeq, events, participants, incident } = get();
    if (!incident && !bug('reconnect-storm')) return; // no snapshot yet: the snapshot will carry this event
    if (e.seq <= lastSeq) return; // already have it (snapshot overlap or retry)
    if (e.seq > lastSeq + 1) return void set({ needsResync: true }); // a gap: ask for the missing part
    set({
      events: [...events, e],
      lastSeq: e.seq,
      participants: reduceParticipants(participants, e),
      incident:
        e.type === 'incident.ended' && incident
          ? { ...incident, status: 'ended', endedAt: e.ts }
          : e.type === 'incident.moved' && incident
            ? { ...incident, location: { latitude: Number(e.data.latitude), longitude: Number(e.data.longitude) } }
            : incident,
    });
  },

  setLink(link) {
    set({ link });
  },

  reset() {
    set({ ...empty });
  },
}));
