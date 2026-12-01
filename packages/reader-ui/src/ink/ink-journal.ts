import type { SyncStore } from '../book/position-journal';

/**
 * Write-ahead journal of unsaved ink pages (CLAUDE.md "Never lose input"): each entry is the
 * whole page, encoded (§5.1), written synchronously. IndexedDB writes can be cut off by a reload
 * or by Android killing the app; an entry found at open was never saved and wins.
 * `null` = the page's ink was all erased.
 */
export class InkJournal {
  private readonly store: SyncStore | null;
  private readonly key: string;

  constructor(store: SyncStore | null, bookId: string) {
    this.store = store;
    this.key = `reader.ink.${bookId}`;
  }

  entries(): Map<number, Uint8Array | null> {
    const out = new Map<number, Uint8Array | null>();
    for (const [page, b64] of Object.entries(this.raw())) {
      const n = Number(page);
      if (!Number.isInteger(n) || n < 0) continue;
      try {
        out.set(n, b64 === '' ? null : fromBase64(b64));
      } catch {
        // A damaged entry is skipped; IndexedDB keeps the last saved state of that page.
      }
    }
    return out;
  }

  set(page: number, bytes: Uint8Array | null): void {
    this.write({ ...this.raw(), [page]: bytes ? toBase64(bytes) : '' });
  }

  /** Drops the page's entry if it still holds `bytes` (nothing newer was journaled meanwhile). */
  landed(page: number, bytes: Uint8Array | null): void {
    const all = this.raw();
    if (all[page] !== (bytes ? toBase64(bytes) : '')) return;
    this.write(Object.fromEntries(Object.entries(all).filter(([p]) => p !== String(page))));
  }

  private raw(): Record<string, string> {
    try {
      const raw = this.store?.getItem(this.key);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      return Object.fromEntries(
        Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string'),
      );
    } catch {
      return {};
    }
  }

  private write(all: Record<string, string>): void {
    try {
      if (Object.keys(all).length === 0) this.store?.removeItem(this.key);
      else this.store?.setItem(this.key, JSON.stringify(all));
    } catch {
      // Storage full or disabled: the debounced IndexedDB save still runs.
    }
  }
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  // Chunked: String.fromCharCode(...bigArray) overflows the argument limit.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
