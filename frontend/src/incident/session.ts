/** What this browser remembers about an incident it joined: lets a refresh resume as the same person. */
export interface Session {
  incidentId: string;
  participantId: string;
  key: string;
  name: string;
  isOwner: boolean;
  /** Owner only: the secret link others use to get in, and the link for reviewers. */
  joinToken?: string;
  reviewToken?: string;
}

const k = (id: string) => `incident-session:${id}`;

export function loadSession(id: string): Session | null {
  try {
    const raw = localStorage.getItem(k(id));
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session): void {
  localStorage.setItem(k(s.incidentId), JSON.stringify(s));
}

export function clearSession(id: string): void {
  localStorage.removeItem(k(id));
}

export const joinLink = (incidentId: string, token: string) => `${window.location.origin}/i/${incidentId}?t=${token}`;
