/**
 * Quicksave markers (PLAN.md §6, T1.4.3): auto names, colors, bar order, and which pages to
 * keep pre-rendered. Colors are theme palette slots, never colors (§10.1).
 */
import type { Marker } from '../model/records.ts';
import { MARKER_SLOTS } from '../theme/presets.ts';
/** Alt+1…9 reach the first nine markers. */
export const MARKER_SHORTCUTS = 9;

/** Auto name: the page as the reader sees it (1-based). */
export function markerName(page: number): string {
  return `p. ${page + 1}`;
}

/** The least used color slot (ties: the lowest), so new markers stay distinguishable. */
export function nextColorSlot(markers: readonly Pick<Marker, 'colorSlot'>[]): number {
  const counts = new Array<number>(MARKER_SLOTS).fill(0);
  for (const m of markers) {
    if (m.colorSlot >= 0 && m.colorSlot < MARKER_SLOTS)
      counts[m.colorSlot] = (counts[m.colorSlot] ?? 0) + 1;
  }
  return counts.indexOf(Math.min(...counts));
}

/** The dot's slot: its own when set and valid, else the marker's color. */
export function markerDotSlot(m: Pick<Marker, 'colorSlot' | 'dotSlot'>): number {
  const d = m.dotSlot;
  return d !== undefined && Number.isInteger(d) && d >= 0 && d < MARKER_SLOTS ? d : m.colorSlot;
}

/** `order` for a marker added at the end of the bar. */
export function nextOrder(markers: readonly Pick<Marker, 'order'>[]): number {
  return markers.reduce((m, x) => Math.max(m, x.order + 1), 0);
}

/** Bar order: `order`, then creation time. */
export function sortMarkers<T extends Pick<Marker, 'order' | 'createdAt'>>(
  markers: readonly T[],
): T[] {
  return [...markers].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

/**
 * Moves the marker at `from` to `to` (indices in bar order) and renumbers: returns the ids in
 * their new order. Out-of-range indices change nothing.
 */
export function reorderMarkers(ids: readonly string[], from: number, to: number): string[] {
  if (from < 0 || from >= ids.length || to < 0 || to >= ids.length || from === to) return [...ids];
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

/** The marker Alt+`n` jumps to (1-based), if any. */
export function markerForShortcut<T>(barOrder: readonly T[], n: number): T | null {
  if (!Number.isInteger(n) || n < 1 || n > MARKER_SHORTCUTS) return null;
  return barOrder[n - 1] ?? null;
}

/**
 * Pages kept pre-rendered at low resolution (§10.2), so a marker jump or a Return shows a page
 * at once: every marker's page and the Return targets, without duplicates.
 */
export function prerenderPages(
  markers: readonly Pick<Marker, 'page'>[],
  returnTargets: readonly { page: number }[],
): number[] {
  return [...new Set([...markers.map((m) => m.page), ...returnTargets.map((r) => r.page)])];
}
