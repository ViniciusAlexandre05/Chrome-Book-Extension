/**
 * A folder's book + notebook split screen (§9.3, T2.5.3): which two items are open and how the
 * screen is shared. Stored as `Folder.lastLayout` (opaque to storage), so it's validated here.
 */
export interface FolderSplit {
  bookId: string;
  notebookId: string;
  /** The book pane's share of the screen (left in landscape, top in portrait). */
  ratio: number;
}

/** Neither pane gets smaller than this share: a pane must stay usable. */
export const SPLIT_MIN_RATIO = 0.2;
export const SPLIT_MAX_RATIO = 1 - SPLIT_MIN_RATIO;
/** Keyboard step on the divider. */
export const SPLIT_KEY_STEP = 0.05;

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0.5;
  return Math.min(SPLIT_MAX_RATIO, Math.max(SPLIT_MIN_RATIO, ratio));
}

/** The ratio for a divider dragged to `pos` (px) along a split container from `start`, `size` long. */
export function splitRatioAt(pos: number, start: number, size: number): number {
  if (!(size > 0)) return 0.5;
  return clampSplitRatio((pos - start) / size);
}

/** A stored layout, validated (anything else → null). */
export function parseFolderSplit(value: unknown): FolderSplit | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.bookId !== 'string' || typeof v.notebookId !== 'string') return null;
  if (v.bookId === '' || v.notebookId === '') return null;
  const ratio = typeof v.ratio === 'number' ? clampSplitRatio(v.ratio) : 0.5;
  return { bookId: v.bookId, notebookId: v.notebookId, ratio };
}

/**
 * What Split opens: the last split's book and notebook while they're still in the folder,
 * otherwise the folder's first ones (in folder order). Null when the folder lacks either.
 */
export function chooseFolderSplit(
  books: readonly string[],
  notebooks: readonly string[],
  last: unknown,
): FolderSplit | null {
  const prev = parseFolderSplit(last);
  const bookId = prev && books.includes(prev.bookId) ? prev.bookId : books[0];
  const notebookId = prev && notebooks.includes(prev.notebookId) ? prev.notebookId : notebooks[0];
  if (bookId === undefined || notebookId === undefined) return null;
  return { bookId, notebookId, ratio: prev?.ratio ?? 0.5 };
}
