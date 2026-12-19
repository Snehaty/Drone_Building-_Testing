import { apiFetch } from '../api/client';

let active = new Set<string>();
let loaded: Promise<void> | null = null;

/** The product reads its own switchable defects (used to demonstrate the test system). */
export function loadFlags(): Promise<void> {
  loaded ??= apiFetch<{ active: string[] }>('/api/control/bugs')
    .then((r) => void (active = new Set(r.active)))
    .catch(() => undefined);
  return loaded;
}

export const bug = (name: string) => active.has(name);
