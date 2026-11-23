/**
 * Split view (PLAN.md §13.2, T1.4.1): 1, 2 side by side ('2h'), 2 stacked ('2v') or 4 panes of
 * the same book, on a CSS grid whose divider tracks can be dragged. Pure layout math only.
 */
import type { PaneLayout } from '../model/records.ts';

export const PANE_COUNT: Readonly<Record<PaneLayout, number>> = {
  '1': 1,
  '2h': 2,
  '2v': 2,
  '4': 4,
};
export const PANE_LAYOUTS: readonly PaneLayout[] = ['1', '2h', '2v', '4'];

/** Where the dividers sit, as fractions of the split area (x: vertical divider, y: horizontal). */
export interface Split {
  x: number;
  y: number;
}

export const DEFAULT_SPLIT: Split = { x: 0.5, y: 0.5 };
/** Divider thickness, CSS px (a comfortable grab target). */
export const DIVIDER_PX = 6;
/** No pane gets narrower or shorter than this, CSS px. */
export const MIN_PANE_PX = 160;

const splitsX = (l: PaneLayout) => l === '2h' || l === '4';
const splitsY = (l: PaneLayout) => l === '2v' || l === '4';

/** `grid-template-columns` / `-rows` for a layout. */
export function gridTemplate(layout: PaneLayout, split: Split): { columns: string; rows: string } {
  const track = (on: boolean, f: number) =>
    on ? `minmax(0, ${f}fr) ${DIVIDER_PX}px minmax(0, ${1 - f}fr)` : 'minmax(0, 1fr)';
  return { columns: track(splitsX(layout), split.x), rows: track(splitsY(layout), split.y) };
}

export interface GridCell {
  /** 1-based CSS grid lines. */
  row: number;
  col: number;
}

/** Grid cell of each pane, in reading order (left to right, top to bottom). */
export function paneCells(layout: PaneLayout): GridCell[] {
  const cols = splitsX(layout) ? [1, 3] : [1];
  const rows = splitsY(layout) ? [1, 3] : [1];
  return rows.flatMap((row) => cols.map((col) => ({ row, col })));
}

/** The dividers of a layout: which axis each one moves. */
export function dividers(layout: PaneLayout): ('x' | 'y')[] {
  return [
    ...(splitsX(layout) ? (['x'] as const) : []),
    ...(splitsY(layout) ? (['y'] as const) : []),
  ];
}

/** A divider dragged to `px` (from the start of an area `totalPx` long), as a fraction. */
export function dividerFraction(px: number, totalPx: number, minPanePx = MIN_PANE_PX): number {
  const room = totalPx - DIVIDER_PX;
  if (room <= 0) return 0.5;
  const min = Math.min(minPanePx, room / 2);
  const left = Math.min(Math.max(px - DIVIDER_PX / 2, min), room - min);
  return left / room;
}

/** Focus after a layout change: the same pane if it still exists, else the last one. */
export function focusAfterLayout(focused: number, layout: PaneLayout): number {
  return Math.min(Math.max(0, focused), PANE_COUNT[layout] - 1);
}
