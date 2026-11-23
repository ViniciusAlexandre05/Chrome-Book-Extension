/**
 * Finding an equation by label (PLAN.md §3.4 "Duplicate labels"): exercise sections and appendices
 * reuse numbers, so a label can be defined more than once. The definition closest before the
 * reference wins (that's the one in the same chapter or section); otherwise the nearest after.
 */
import type { EquationEntry, ViewPosition } from '../model/records.ts';
import { parseLabel } from './label-names.ts';

export function resolveLabel(
  entries: readonly EquationEntry[],
  label: string,
  fromPage: number,
): EquationEntry | null {
  let before: EquationEntry | null = null;
  let after: EquationEntry | null = null;
  for (const e of entries) {
    if (e.label !== label) continue;
    if (e.page <= fromPage) {
      if (!before || e.page > before.page) before = e;
    } else if (!after || e.page < after.page) {
      after = e;
    }
  }
  return before ?? after;
}

/** Where to scroll to show an equation: a little above its top (zoom-independent). */
export function entryPosition(
  entry: EquationEntry,
  pageHeight: number,
): Pick<ViewPosition, 'page' | 'pageOffset'> {
  const top = Math.max(0, entry.bbox[1] - 24);
  return { page: entry.page, pageOffset: pageHeight > 0 ? top / pageHeight : 0 };
}

/** Label sort key: chapter (numbers before letters), then number, then suffix. */
function sortKey(label: string): [number, number, string] {
  const p = parseLabel(label);
  if (!p) return [Number.MAX_SAFE_INTEGER, 0, label];
  const chapter = /^\d+$/.test(p.chapter) ? Number(p.chapter) : 10_000 + p.chapter.charCodeAt(0);
  return [chapter, p.number, p.suffix];
}

/** Book order of labels: 1.2 < 1.10 < 2.1 < A.1; 3.6 < 3.6a. */
export function compareLabels(a: string, b: string): number {
  const ka = sortKey(a);
  const kb = sortKey(b);
  return ka[0] - kb[0] || ka[1] - kb[1] || ka[2].localeCompare(kb[2]);
}

/**
 * Equations matching what the reader typed (`3.6`, `(3.6`, `3.`), best first: exact label,
 * then labels starting with it, in label order. For the Ctrl+E palette and the sidebar search.
 */
export function searchLabels(
  entries: readonly EquationEntry[],
  query: string,
  limit = 50,
): EquationEntry[] {
  const q = query.replace(/[()\s]/g, '').replace(/^eq\.?/i, '');
  const matches = q ? entries.filter((e) => e.label.startsWith(q)) : [...entries];
  return matches
    .sort((a, b) => {
      if ((a.label === q) !== (b.label === q)) return a.label === q ? -1 : 1;
      return compareLabels(a.label, b.label) || a.page - b.page;
    })
    .slice(0, limit);
}
