import type { Marker } from '@reader/core';
import type { SyncStore } from './position-journal';

/** A marker as last edited, and when (ms): what IndexedDB should hold once the write lands. */
export interface MarkerEntry {
  marker: Marker;
  at: number;
}

/**
 * Write-ahead journal for marker edits (CLAUDE.md "Never lose input"). A single IndexedDB put
 * survives an immediate reload, but not one queued behind other marker writes (rename, then
 * delete, then reload: the delete was lost). Every edit is written here synchronously and
 * cleared once its IndexedDB write landed; entries found on load are replayed.
 */
export class MarkerJournal {
  private readonly store: SyncStore | null;
  private readonly key: string;

  constructor(store: SyncStore | null, bookId: string) {
    this.store = store;
    this.key = `reader.markers.${bookId}`;
  }

  private readAll(): Record<string, MarkerEntry> {
    try {
      const raw = this.store?.getItem(this.key);
      const v: unknown = raw ? JSON.parse(raw) : null;
      return v && typeof v === 'object' ? (v as Record<string, MarkerEntry>) : {};
    } catch {
      return {};
    }
  }

  private writeAll(all: Record<string, MarkerEntry>): void {
    try {
      if (Object.keys(all).length === 0) this.store?.removeItem(this.key);
      else this.store?.setItem(this.key, JSON.stringify(all));
    } catch {
      // storage full or disabled: IndexedDB stays the source of truth
    }
  }

  /** Journals the marker as it will be after the edit; returns the entry's time (for `landed`). */
  record(marker: Marker, now = Date.now()): number {
    const all = this.readAll();
    all[marker.id] = { marker, at: now };
    this.writeAll(all);
    return now;
  }

  /** The write journaled at `at` reached IndexedDB: drop the entry unless a newer one replaced it. */
  landed(id: string, at: number): void {
    const all = this.readAll();
    if (all[id]?.at !== at) return;
    this.writeAll(Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)));
  }

  entries(): MarkerEntry[] {
    return Object.values(this.readAll()).filter(
      (e) => e && typeof e.at === 'number' && e.marker && typeof e.marker.id === 'string',
    );
  }
}

/**
 * Applies journaled edits to the markers loaded from IndexedDB (live ones only). An entry wins
 * when IndexedDB has no live record (it was never written, or a restore didn't land) or an older
 * one. Returns the live list and the entries to write again.
 */
export function mergeMarkerJournal(
  loaded: readonly Marker[],
  entries: readonly MarkerEntry[],
): { markers: Marker[]; replay: MarkerEntry[] } {
  const byId = new Map(loaded.map((m) => [m.id, m]));
  const replay: MarkerEntry[] = [];
  for (const e of entries) {
    const db = byId.get(e.marker.id);
    if (db && db.updatedAt >= e.at) continue; // IndexedDB already has this edit (or newer)
    if (!db && e.marker.deleted) continue; // deleted, and IndexedDB doesn't show it either
    replay.push(e);
    if (e.marker.deleted) byId.delete(e.marker.id);
    else byId.set(e.marker.id, e.marker);
  }
  return { markers: [...byId.values()], replay };
}
