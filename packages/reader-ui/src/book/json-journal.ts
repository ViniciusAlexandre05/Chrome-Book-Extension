import type { SyncStore } from './position-journal';

/**
 * Write-ahead journal for small JSON state (CLAUDE.md "Never lose input"): written synchronously
 * on every change (survives an immediate reload), cleared once the IndexedDB save of that same
 * value landed. An entry found on load is newer than IndexedDB.
 */
export class JsonJournal<T> {
  private readonly store: SyncStore | null;
  private readonly key: string;

  constructor(store: SyncStore | null, key: string) {
    this.store = store;
    this.key = key;
  }

  write(value: T): void {
    try {
      this.store?.setItem(this.key, JSON.stringify(value));
    } catch {
      // storage full or disabled: IndexedDB stays the source of truth
    }
  }

  read(): unknown {
    try {
      const raw = this.store?.getItem(this.key);
      return raw ? (JSON.parse(raw) as unknown) : null;
    } catch {
      return null;
    }
  }

  /** Clears the entry if it still holds `saved` (nothing newer was written meanwhile). */
  clear(saved: T): void {
    try {
      if (this.store?.getItem(this.key) === JSON.stringify(saved)) this.store.removeItem(this.key);
    } catch {
      // ignore, see write()
    }
  }
}
