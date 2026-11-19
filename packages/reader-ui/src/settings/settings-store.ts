import {
  mergePatch,
  resolveSettings,
  unsetPath,
  type Settings,
  type SettingsPatch,
} from '@reader/core';
import type { SyncStore } from '../book/position-journal';

/** The two levels v1 edits (folders arrive in v2). */
export type EditableScope = 'global' | 'book';

/** Storage for settings levels (the settings repository in the app, a fake in tests). */
export interface SettingsLevels {
  getLevel(scope: EditableScope, scopeId?: string): Promise<unknown>;
  saveLevel(scope: EditableScope, scopeId: string, values: unknown): Promise<unknown>;
}

const SAVE_DELAY_MS = 500;
const JOURNAL_PREFIX = 'reader.settings.';

/**
 * Settings for the running app (PLAN.md §10.3): global level + the open book's level + optional
 * overrides (e.g. the test harness's `?theme=`), resolved and validated by core.
 *
 * Changes apply at once (live preview) and are saved to IndexedDB after a short pause. Each
 * change is also written synchronously to a small journal (localStorage), cleared when the save
 * lands; a journal entry found on load is newer than IndexedDB and wins (CLAUDE.md "Never lose
 * input": async writes can be cut off by a reload).
 */
export class SettingsStore {
  private readonly levels: SettingsLevels;
  private readonly journal: SyncStore | null;
  private readonly overrides: unknown[];
  private global: Record<string, unknown> = {};
  private book: Record<string, unknown> = {};
  private bookId: string | null = null;
  private snapshot: Settings;
  private readonly listeners = new Set<() => void>();
  private readonly dirty = new Set<EditableScope>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  onError: (err: unknown) => void = () => {};

  constructor(levels: SettingsLevels, journal: SyncStore | null, overrides: unknown[] = []) {
    this.levels = levels;
    this.journal = journal;
    this.overrides = overrides;
    this.snapshot = this.resolve();
  }

  /** Current effective settings (stable object until something changes). */
  readonly getSnapshot = (): Settings => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The raw stored level (for "this book / global" scope toggles in the settings screen). */
  level(scope: EditableScope): Record<string, unknown> {
    return scope === 'global' ? this.global : this.book;
  }

  async loadGlobal(): Promise<void> {
    this.global = await this.loadLevel('global', '');
    this.changed();
  }

  /** Switches the book level to `bookId` (flushing the previous book's pending changes). */
  async openBook(bookId: string): Promise<void> {
    await this.flush();
    this.bookId = bookId;
    this.book = await this.loadLevel('book', bookId);
    this.changed();
  }

  async closeBook(): Promise<void> {
    await this.flush();
    this.bookId = null;
    this.book = {};
    this.changed();
  }

  /** Applies a change at `scope` now; saved shortly after. */
  update(scope: EditableScope, patch: SettingsPatch): void {
    this.setLevel(scope, mergePatch(this.level(scope), patch));
  }

  /** Removes a setting from `scope`, so the less specific level applies again. */
  reset(scope: EditableScope, path: string): void {
    this.setLevel(scope, unsetPath(this.level(scope), path));
  }

  /** Saves pending changes now (page hidden, closing, switching books). */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const scopes = [...this.dirty];
    this.dirty.clear();
    for (const scope of scopes) {
      const id = scope === 'global' ? '' : this.bookId;
      if (id === null) continue;
      const values = this.level(scope);
      try {
        await this.levels.saveLevel(scope, id, values);
        // Clear the journal only if nothing newer was written meanwhile.
        if (this.readJournal(scope, id) === JSON.stringify(values)) this.removeJournal(scope, id);
      } catch (err) {
        this.onError(err);
      }
    }
  }

  // ---- internals ----

  private resolve(): Settings {
    return resolveSettings(this.global, undefined, this.book, ...this.overrides);
  }

  private changed(): void {
    this.snapshot = this.resolve();
    for (const l of this.listeners) l();
  }

  private setLevel(scope: EditableScope, values: Record<string, unknown>): void {
    const id = scope === 'global' ? '' : this.bookId;
    if (id === null) return; // no book open: nothing to attach a book setting to
    if (scope === 'global') this.global = values;
    else this.book = values;
    this.writeJournal(scope, id, JSON.stringify(values));
    this.dirty.add(scope);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
    this.changed();
  }

  private async loadLevel(scope: EditableScope, id: string): Promise<Record<string, unknown>> {
    const journaled = this.readJournal(scope, id);
    if (journaled !== null) {
      try {
        const values = JSON.parse(journaled) as unknown;
        if (values && typeof values === 'object' && !Array.isArray(values)) {
          // The last save didn't land: persist what the journal kept.
          this.dirty.add(scope);
          if (!this.timer) this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
          return values as Record<string, unknown>;
        }
      } catch {
        // corrupt journal entry: fall back to IndexedDB
      }
    }
    const stored = await this.levels.getLevel(scope, id);
    return stored && typeof stored === 'object' && !Array.isArray(stored)
      ? (stored as Record<string, unknown>)
      : {};
  }

  private key(scope: EditableScope, id: string): string {
    return `${JOURNAL_PREFIX}${scope}.${id}`;
  }

  private readJournal(scope: EditableScope, id: string): string | null {
    try {
      return this.journal?.getItem(this.key(scope, id)) ?? null;
    } catch {
      return null;
    }
  }

  private writeJournal(scope: EditableScope, id: string, json: string): void {
    try {
      this.journal?.setItem(this.key(scope, id), json);
    } catch {
      // storage full/disabled: IndexedDB stays the source of truth
    }
  }

  private removeJournal(scope: EditableScope, id: string): void {
    try {
      this.journal?.removeItem(this.key(scope, id));
    } catch {
      // ignore, see writeJournal
    }
  }
}
