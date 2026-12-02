import type { Notebook, PageSize } from '../model/records.ts';

/**
 * Notebooks (§9.1, §9.3–9.4): pages of a fixed size you write and type on. Pure rules shared by
 * the notebook view and storage; geometry is in page points like PDF pages (CLAUDE.md "Units").
 */

export type NotebookTemplate = Notebook['template'];

export const NOTEBOOK_TEMPLATES: readonly NotebookTemplate[] = ['blank', 'lined', 'grid'];

/** A4 in points: the notebook page a tablet shows at about the width of a book page. */
export const NOTEBOOK_PAGE_SIZE: PageSize = [595, 842];

/** Longest notebook title kept (a card and a toolbar show one line). */
export const NOTEBOOK_TITLE_MAX = 80;

/** Pages a notebook may hold: far above real use, a guard against a runaway "add page". */
export const NOTEBOOK_MAX_PAGES = 2000;

/** How a template rules its page, in points: line spacing and the clear band at the top. */
export interface TemplateRules {
  /** Distance between lines (lined) or grid cells (grid), points. 0 = blank. */
  spacing: number;
  /** No lines above this (a header band, like paper), points. */
  top: number;
  /** Vertical lines too (grid). */
  columns: boolean;
}

/** College-ruled lines (~8.5 mm) and a 5 mm grid, the usual paper. */
export function templateRules(template: NotebookTemplate): TemplateRules {
  switch (template) {
    case 'lined':
      return { spacing: 24, top: 72, columns: false };
    case 'grid':
      return { spacing: 14.17, top: 0, columns: true };
    default:
      return { spacing: 0, top: 0, columns: false };
  }
}

/** A typed title, cleaned: trimmed, inner whitespace collapsed, capped. Empty → null. */
export function cleanNotebookTitle(input: string): string | null {
  const t = input.replace(/\s+/g, ' ').trim().slice(0, NOTEBOOK_TITLE_MAX).trim();
  return t === '' ? null : t;
}

/** "Notebook", then "Notebook 2", "Notebook 3"… skipping names the folder already uses. */
export function defaultNotebookTitle(existing: readonly string[]): string {
  const taken = new Set(existing.map((t) => t.trim().toLowerCase()));
  if (!taken.has('notebook')) return 'Notebook';
  for (let n = 2; ; n++) if (!taken.has(`notebook ${n}`)) return `Notebook ${n}`;
}

/**
 * CSS px per point for a notebook in a pane `available` px wide: fit the width, but no wider
 * than `maxCss` (a page stretched across a landscape tablet has lines too long to write on).
 */
export function notebookZoom(available: number, pageWidth: number, maxCss = 900): number {
  if (!(pageWidth > 0)) return 1;
  const w = Math.min(Math.max(available, 160), maxCss);
  return w / pageWidth;
}

/** A page record's place in its notebook. */
export interface PageSlot {
  id: string;
  index: number;
}

/**
 * Index changes after removing the page at `removed` (§7: the page is tombstoned, the ones after
 * it move up one). Only pages whose index changes are returned, in order.
 */
export function shiftAfterRemove(pages: readonly PageSlot[], removed: number): PageSlot[] {
  return pages
    .filter((p) => p.index > removed)
    .sort((a, b) => a.index - b.index)
    .map((p) => ({ id: p.id, index: p.index - 1 }));
}

/**
 * Index changes to insert a page at `at` (0 … count): the pages from `at` on move down one.
 * Returned last first, the order to write them in without two live pages sharing an index.
 */
export function shiftForInsert(pages: readonly PageSlot[], at: number): PageSlot[] {
  return pages
    .filter((p) => p.index >= at)
    .sort((a, b) => b.index - a.index)
    .map((p) => ({ id: p.id, index: p.index + 1 }));
}

/**
 * Pages in order with contiguous indexes 0…n-1, whatever the stored indexes say (an interrupted
 * reorder can leave a gap or a duplicate; the view must still show every page once). Ties keep
 * the older page first.
 */
export function normalizePageOrder<T extends PageSlot & { createdAt: number }>(
  pages: readonly T[],
): T[] {
  return [...pages].sort((a, b) => a.index - b.index || a.createdAt - b.createdAt);
}
