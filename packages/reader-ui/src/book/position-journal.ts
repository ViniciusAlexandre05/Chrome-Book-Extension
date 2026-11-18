import type { ViewPosition } from '@reader/core';

/** Minimal synchronous key-value store (window.localStorage in the app, a Map in tests). */
export interface SyncStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PREFIX = 'reader.position.';

/**
 * Write-ahead journal for the reading position. IndexedDB writes are async and can be cut off
 * when the page unloads, so on `pagehide`/hide the position is *also* written synchronously here
 * (CLAUDE.md "Never lose input"). A successful IndexedDB save clears the entry; an entry found on
 * open means that save never landed, so it wins.
 */
export class PositionJournal {
  private readonly store: SyncStore | null;

  constructor(store: SyncStore | null) {
    this.store = store;
  }

  write(bookId: string, position: ViewPosition): void {
    try {
      this.store?.setItem(PREFIX + bookId, JSON.stringify(position));
    } catch {
      // Storage full or disabled (private mode): IndexedDB remains the source of truth.
    }
  }

  read(bookId: string): ViewPosition | null {
    let raw: string | null;
    try {
      raw = this.store?.getItem(PREFIX + bookId) ?? null;
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as Partial<ViewPosition>;
      const ok =
        typeof v.page === 'number' &&
        Number.isInteger(v.page) &&
        v.page >= 0 &&
        typeof v.pageOffset === 'number' &&
        Number.isFinite(v.pageOffset) &&
        typeof v.zoom === 'number' &&
        v.zoom > 0;
      return ok
        ? { page: v.page as number, pageOffset: v.pageOffset as number, zoom: v.zoom as number }
        : null;
    } catch {
      return null;
    }
  }

  /** Clears the entry once IndexedDB holds `saved` (only if nothing newer was journaled since). */
  clear(bookId: string, saved: ViewPosition): void {
    const current = this.read(bookId);
    if (!current) return;
    if (
      current.page === saved.page &&
      current.pageOffset === saved.pageOffset &&
      current.zoom === saved.zoom
    ) {
      try {
        this.store?.removeItem(PREFIX + bookId);
      } catch {
        // ignore: see write()
      }
    }
  }
}

/** localStorage when usable (it may throw in private mode or sandboxed frames). */
export function browserJournalStore(): SyncStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
