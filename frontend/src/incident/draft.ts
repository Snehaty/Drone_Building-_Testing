import { create } from 'zustand';
import type { GeoPoint, MarkerCategory, MarkerKind } from '@cockpit/protocol';

/** A mark being drawn. Map clicks add vertices while `picking` is on. */
interface Draft {
  kind: MarkerKind;
  category: MarkerCategory;
  label: string;
  points: GeoPoint[];
  picking: boolean;
  image?: string;
  /** Set when editing the shape of an existing mark instead of creating a new one. */
  editingId: string | null;
  set: (p: Partial<Omit<Draft, 'set' | 'addPoint' | 'reset'>>) => void;
  addPoint: (p: GeoPoint) => void;
  reset: () => void;
}

const blank = { kind: 'point' as MarkerKind, category: 'hazard' as MarkerCategory, label: '', points: [] as GeoPoint[], picking: false, image: undefined, editingId: null };

export const useDraft = create<Draft>((set) => ({
  ...blank,
  set: (p) => set(p),
  addPoint: (p) =>
    set((d) => ({ points: d.kind === 'point' ? [p] : [...d.points, p] })),
  reset: () => set({ ...blank }),
}));

export function parseCoords(text: string): GeoPoint[] | null {
  const parts = text.split(/[;\n]+/).map((x) => x.trim()).filter(Boolean);
  const pts: GeoPoint[] = [];
  for (const part of parts) {
    const m = part.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) return null;
    pts.push({ latitude: Number(m[1]), longitude: Number(m[2]) });
  }
  return pts;
}
