import { keptTextBoxes, parseEmbeds, parseTextBoxes, type Embed, type TextBox } from '@reader/core';
import type { SyncStore } from '../book/position-journal';

export interface PageItemsBackend<T> {
  load(page: number): Promise<T[]>;
  save(page: number, items: T[]): Promise<void>;
}
export type TextBackend = PageItemsBackend<TextBox>;

/** Typing pauses this long before the IndexedDB write; the journal is written at once. */
const SAVE_DELAY_MS = 600;

/**
 * Things on a notebook's pages kept per page index like its ink (typed text T2.5.2, embeds
 * T2.5.4): loaded when a page is shown, saved after a pause. Every change is also written
 * synchronously to a journal (CLAUDE.md "Never lose input"), and an entry found at open was never
 * saved and wins. `kept` drops what isn't worth saving (blank text boxes being typed in).
 */
export class NotebookPageStore<T> {
  private readonly pages = new Map<number, T[]>();
  private readonly loading = new Map<number, Promise<void>>();
  private readonly dirty = new Set<number>();
  private readonly listeners = new Set<(page: number) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> = Promise.resolve();

  constructor(
    private readonly backend: PageItemsBackend<T>,
    private readonly store: SyncStore | null,
    /** The journal's localStorage key. */
    private readonly key: string,
    private readonly parse: (value: unknown) => T[],
    private readonly kept: (items: readonly T[]) => T[],
    private readonly onError: (err: unknown) => void = () => {},
  ) {
    // Unsaved changes from last time: it wins over IndexedDB, and is saved now.
    const journaled = this.journal();
    for (const [page, boxes] of journaled) {
      this.pages.set(page, boxes);
      this.dirty.add(page);
    }
    // Rewritten clean: a damaged entry would otherwise never clear.
    this.write(Object.fromEntries(journaled));
    if (this.dirty.size > 0) this.schedule(0);
  }

  /** The page's items, or null while they load. */
  items(page: number): readonly T[] | null {
    return this.pages.get(page) ?? null;
  }

  /** Loads the page's boxes if needed; listeners hear when they're there. */
  show(page: number): void {
    if (this.pages.has(page) || this.loading.has(page)) return;
    const p = this.backend.load(page).then(
      (boxes) => {
        this.loading.delete(page);
        if (this.pages.has(page)) return; // a journal entry got there first
        this.pages.set(page, this.parse(boxes));
        this.emit(page);
      },
      (err: unknown) => {
        this.loading.delete(page);
        this.onError(err);
      },
    );
    this.loading.set(page, p);
  }

  /** The page's boxes changed (a box typed in, placed, moved or removed). */
  set(page: number, boxes: T[]): void {
    if (!this.pages.has(page)) return; // never over boxes that haven't loaded
    this.pages.set(page, boxes);
    this.dirty.add(page);
    this.writeJournal(page, this.kept(boxes));
    this.schedule(SAVE_DELAY_MS);
  }

  subscribe(fn: (page: number) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Writes every unsaved page now. Rejects if one couldn't be saved (it stays journaled). */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const run = this.saving.then(() => this.saveDirty());
    this.saving = run.catch(() => {});
    return run;
  }

  private schedule(delay: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush().catch((err: unknown) => this.onError(err));
    }, delay);
  }

  private async saveDirty(): Promise<void> {
    let failure: unknown = null;
    for (const page of [...this.dirty]) {
      const boxes = this.kept(this.pages.get(page) ?? []);
      this.dirty.delete(page);
      try {
        await this.backend.save(page, boxes);
        this.landed(page, boxes);
      } catch (err) {
        // Kept dirty and journaled: the next change or flush tries again.
        if (!this.dirty.has(page)) this.dirty.add(page);
        failure ??= err;
      }
    }
    if (failure !== null) throw failure;
  }

  private emit(page: number): void {
    for (const fn of this.listeners) fn(page);
  }

  // ---- journal: { [page]: boxes } of pages not yet saved ----

  private journal(): Map<number, T[]> {
    const out = new Map<number, T[]>();
    for (const [page, boxes] of Object.entries(this.raw())) {
      const n = Number(page);
      if (Number.isInteger(n) && n >= 0) out.set(n, this.parse(boxes));
    }
    return out;
  }

  private writeJournal(page: number, boxes: T[]): void {
    this.write({ ...this.raw(), [page]: boxes });
  }

  /** Drops the page's entry if it still holds what was saved (nothing newer was typed). */
  private landed(page: number, boxes: T[]): void {
    const all = this.raw();
    if (!(String(page) in all)) return;
    if (JSON.stringify(all[String(page)]) !== JSON.stringify(boxes)) return;
    this.write(Object.fromEntries(Object.entries(all).filter(([p]) => p !== String(page))));
  }

  private raw(): Record<string, unknown> {
    try {
      const raw = this.store?.getItem(this.key);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      return { ...(parsed as Record<string, unknown>) };
    } catch {
      return {};
    }
  }

  private write(all: Record<string, unknown>): void {
    try {
      if (Object.keys(all).length === 0) this.store?.removeItem(this.key);
      else this.store?.setItem(this.key, JSON.stringify(all));
    } catch {
      // Storage full or disabled: the debounced IndexedDB save still runs.
    }
  }
}

/** A notebook's typed text (T2.5.2). */
export class NotebookTextStore extends NotebookPageStore<TextBox> {
  constructor(
    backend: TextBackend,
    store: SyncStore | null,
    notebookId: string,
    onError?: (err: unknown) => void,
  ) {
    super(backend, store, `reader.nbtext.${notebookId}`, parseTextBoxes, keptTextBoxes, onError);
  }

  boxes(page: number): readonly TextBox[] | null {
    return this.items(page);
  }
}

/** A notebook's embeds (equations T2.5.4): every one is kept. */
export class NotebookEmbedStore extends NotebookPageStore<Embed> {
  constructor(
    backend: PageItemsBackend<Embed>,
    store: SyncStore | null,
    notebookId: string,
    onError?: (err: unknown) => void,
  ) {
    super(backend, store, `reader.nbembed.${notebookId}`, parseEmbeds, (e) => [...e], onError);
  }
}
