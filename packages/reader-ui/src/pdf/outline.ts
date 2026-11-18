import { destinationPosition, type PageView, type ViewPosition } from '@reader/core';
import type { PDFDocumentProxy } from 'pdfjs-dist';

export interface OutlineNode {
  title: string;
  /** Raw PDF.js destination: a name, an explicit array, or null (e.g. URL-only entries). */
  dest: unknown;
  items: OutlineNode[];
}

/** The book's outline (bookmarks), or an empty list. */
export async function loadOutline(doc: PDFDocumentProxy): Promise<OutlineNode[]> {
  type Raw = { title: string; dest: unknown; items: Raw[] };
  const map = (items: Raw[]): OutlineNode[] =>
    items.map((i) => ({ title: i.title.trim() || 'Untitled', dest: i.dest, items: map(i.items) }));
  const raw = (await doc.getOutline()) as Raw[] | null;
  return raw ? map(raw) : [];
}

/**
 * Where a destination points, or null if it can't be resolved (broken or external links).
 * Resolved on click, not up front: an outline can have hundreds of entries.
 */
export async function resolveDestination(
  doc: PDFDocumentProxy,
  dest: unknown,
): Promise<Pick<ViewPosition, 'page' | 'pageOffset'> | null> {
  const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
  if (!Array.isArray(explicit) || explicit.length < 2) return null;
  const [target, kindObj, ...args] = explicit as [unknown, unknown, ...unknown[]];
  let page: number;
  if (typeof target === 'number') {
    page = target; // some producers store a 0-based page index instead of a reference
  } else if (target && typeof target === 'object' && 'num' in target) {
    page = await doc.getPageIndex(target as { num: number; gen: number });
  } else {
    return null;
  }
  if (!Number.isInteger(page) || page < 0 || page >= doc.numPages) return null;
  const kind =
    kindObj && typeof kindObj === 'object' && 'name' in kindObj ? String(kindObj.name) : 'Fit';
  const view = (await doc.getPage(page + 1)).view as unknown as PageView;
  return destinationPosition(page, kind, args, view);
}
