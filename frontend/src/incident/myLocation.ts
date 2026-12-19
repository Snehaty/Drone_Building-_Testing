import { create } from 'zustand';
import type { GeoPoint } from '@cockpit/protocol';

/** Where this device last said it was (from the browser's location service). */
export const useMyLocation = create<{ pos: GeoPoint | null; set: (p: GeoPoint | null) => void }>((set) => ({
  pos: null,
  set: (pos) => set({ pos }),
}));
