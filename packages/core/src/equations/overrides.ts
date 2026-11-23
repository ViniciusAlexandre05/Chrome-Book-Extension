/**
 * The reader's fixes to the index (PLAN.md §3.4, T1.3.3): a dragged crop, or an equation added by
 * hand. They live apart from the (regenerable) index and are laid over every snapshot of it, so
 * they win and survive re-indexing.
 */
import type { EquationEntry, Rect } from '../model/records.ts';
import { LABEL_PATTERN } from './labels.ts';

export interface CropOverride {
  label: string;
  page: number;
  bbox: Rect;
}

/** Smallest crop the edge handles allow (points). */
export const MIN_CROP = 6;

/**
 * Entries with overrides applied: an override replaces the box of the entry with the same label
 * on the same page, else it adds an entry (manual add). Sorted by page, then top.
 */
export function applyOverrides(
  entries: readonly EquationEntry[],
  overrides: readonly CropOverride[],
): EquationEntry[] {
  if (overrides.length === 0) return entries as EquationEntry[];
  const byKey = new Map<string, CropOverride>();
  for (const o of overrides) byKey.set(`${o.label}@${o.page}`, o);
  const out: EquationEntry[] = [];
  for (const e of entries) {
    const key = `${e.label}@${e.page}`;
    const o = byKey.get(key);
    if (o) {
      out.push({ ...e, bbox: [...o.bbox], confidence: 1 });
      byKey.delete(key);
    } else {
      out.push(e);
    }
  }
  for (const o of byKey.values()) {
    out.push({ label: o.label, page: o.page, bbox: [...o.bbox], confidence: 1 });
  }
  return out.sort((a, b) => a.page - b.page || a.bbox[1] - b.bbox[1]);
}

export type Edge = 'left' | 'top' | 'right' | 'bottom';

/** Moves one edge of a crop by `delta` points, kept inside the page and at least MIN_CROP. */
export function dragEdge(
  bbox: Rect,
  edge: Edge,
  delta: number,
  pageWidth: number,
  pageHeight: number,
): Rect {
  const [x0, y0, x1, y1] = bbox;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  switch (edge) {
    case 'left':
      return [clamp(x0 + delta, 0, x1 - MIN_CROP), y0, x1, y1];
    case 'right':
      return [x0, y0, clamp(x1 + delta, x0 + MIN_CROP, pageWidth), y1];
    case 'top':
      return [x0, clamp(y0 + delta, 0, y1 - MIN_CROP), x1, y1];
    case 'bottom':
      return [x0, y0, x1, clamp(y1 + delta, y0 + MIN_CROP, pageHeight)];
  }
}

/** The box spanned by a drag from `a` to `b` (any direction), inside the page; null if tiny. */
export function boxFromDrag(
  a: readonly [number, number],
  b: readonly [number, number],
  pageWidth: number,
  pageHeight: number,
): Rect | null {
  const x0 = Math.max(0, Math.min(a[0], b[0]));
  const x1 = Math.min(pageWidth, Math.max(a[0], b[0]));
  const y0 = Math.max(0, Math.min(a[1], b[1]));
  const y1 = Math.min(pageHeight, Math.max(a[1], b[1]));
  return x1 - x0 >= MIN_CROP && y1 - y0 >= MIN_CROP ? [x0, y0, x1, y1] : null;
}

/** A label typed by the reader (`3.6`, `(3.6)`, ` ( 2.10a ) `), or null if it isn't one. */
export function parseLabelInput(input: string): string | null {
  const bare = input.trim().replace(/^\(|\)$/g, '');
  const m = LABEL_PATTERN.exec(`(${bare.trim()})`);
  return m?.[1] ?? null;
}
