/**
 * Restoring a book's workspace (T1.4.4): split layout, each pane's place, the focused pane and
 * the divider positions, from whatever was saved (possibly by an older or newer version, or
 * half-written). Anything unusable falls back to a sensible value instead of failing.
 */
import type { PaneLayout, ViewPosition } from '../model/records.ts';
import { DEFAULT_SPLIT, PANE_COUNT, PANE_LAYOUTS, type Split } from './split.ts';

export interface PanesState {
  layout: PaneLayout;
  /** One place per pane of the layout. */
  positions: ViewPosition[];
  focusedPane: number;
  split: Split;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

function position(raw: unknown, pageCount: number): ViewPosition | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<ViewPosition>;
  if (!num(p.page) || !num(p.pageOffset)) return null;
  return {
    page: clamp(Math.round(p.page), 0, Math.max(0, pageCount - 1)),
    pageOffset: clamp(p.pageOffset, 0, 1),
    zoom: num(p.zoom) && p.zoom > 0 ? p.zoom : 1,
  };
}

/**
 * The panes state to restore. `fallback` (the book's last reading position) fills panes with
 * no usable place; with nothing usable at all, it's a single pane there.
 */
export function restorePanes(
  saved: {
    layout?: unknown;
    panes?: unknown;
    focusedPane?: unknown;
    split?: unknown;
  } | null,
  pageCount: number,
  fallback: ViewPosition,
): PanesState {
  const layout = PANE_LAYOUTS.find((l) => l === saved?.layout) ?? '1';
  const count = PANE_COUNT[layout];
  const raw = Array.isArray(saved?.panes) ? (saved.panes as unknown[]) : [];
  const places = raw.map((p) =>
    position(p && typeof p === 'object' ? (p as { position?: unknown }).position : null, pageCount),
  );
  const positions = Array.from({ length: count }, (_, i) => places[i] ?? places[0] ?? fallback);
  const focused = num(saved?.focusedPane) ? Math.round(saved.focusedPane) : 0;
  const s = saved?.split as Partial<Split> | undefined;
  const fraction = (v: unknown, d: number) => (num(v) ? clamp(v, 0.1, 0.9) : d);
  return {
    layout,
    positions,
    focusedPane: clamp(focused, 0, count - 1),
    split: { x: fraction(s?.x, DEFAULT_SPLIT.x), y: fraction(s?.y, DEFAULT_SPLIT.y) },
  };
}
