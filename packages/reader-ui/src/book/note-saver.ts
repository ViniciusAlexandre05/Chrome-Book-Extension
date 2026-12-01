import type { SyncStore } from './position-journal';

/** Typing pause before a note is written to IndexedDB (T1.3.4). */
export const NOTE_SAVE_DELAY_MS = 500;

type Drafts = Record<string, string>;

/**
 * Autosave of equation notes (T1.3.4, CLAUDE.md "Never lose input"): every keystroke goes to a
 * synchronous journal of unsaved drafts, then to IndexedDB after a pause, on blur, on close and
 * on pagehide. A draft leaves the journal only once the text that was saved is still the latest.
 */
export class NoteSaver {
  private readonly drafts = new Map<string, string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly save: (label: string, text: string) => Promise<void>;
  private readonly store: SyncStore | null;
  private readonly key: string;
  private readonly onError: (err: unknown) => void;

  constructor(
    save: (label: string, text: string) => Promise<void>,
    store: SyncStore | null,
    bookId: string,
    onError: (err: unknown) => void = () => {},
    /** Journal name: 'notes' for text, 'noteInk' for handwriting (base64, T2.3.2). */
    journal = 'notes',
  ) {
    this.save = save;
    this.store = store;
    this.key = `reader.${journal}.${bookId}`;
    this.onError = onError;
  }

  /**
   * Drafts a previous session journaled but never saved (cut off by unload). They are newer
   * than IndexedDB: the caller shows them and they are saved again.
   */
  recover(): Drafts {
    let found: Drafts = {};
    try {
      const raw = this.store?.getItem(this.key);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        found = Object.fromEntries(
          Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string'),
        );
      }
    } catch {
      // unreadable journal: IndexedDB stays the source of truth
    }
    for (const [label, text] of Object.entries(found)) this.update(label, text);
    return found;
  }

  /** The note changed (a keystroke): journal now, save after a pause. */
  update(label: string, text: string): void {
    this.drafts.set(label, text);
    this.writeJournal();
    const old = this.timers.get(label);
    if (old) clearTimeout(old);
    this.timers.set(
      label,
      setTimeout(() => void this.flush(label), NOTE_SAVE_DELAY_MS),
    );
  }

  /** The unsaved text of a note, if any (what the field must show). */
  draft(label: string): string | undefined {
    return this.drafts.get(label);
  }

  /** Saves one note now (blur, window closed), or every pending note (pagehide). */
  async flush(label?: string): Promise<void> {
    const labels = label === undefined ? [...this.drafts.keys()] : [label];
    await Promise.all(labels.map((l) => this.flushOne(l)));
  }

  private async flushOne(label: string): Promise<void> {
    const timer = this.timers.get(label);
    if (timer) clearTimeout(timer);
    this.timers.delete(label);
    const text = this.drafts.get(label);
    if (text === undefined) return;
    try {
      await this.save(label, text);
    } catch (err) {
      // Kept in the journal: the next update, flush or session retries it.
      this.onError(err);
      return;
    }
    if (this.drafts.get(label) === text) {
      this.drafts.delete(label);
      this.writeJournal();
    }
  }

  private writeJournal(): void {
    try {
      if (this.drafts.size === 0) this.store?.removeItem(this.key);
      else this.store?.setItem(this.key, JSON.stringify(Object.fromEntries(this.drafts)));
    } catch {
      // storage full or disabled: IndexedDB still gets the debounced save
    }
  }
}
