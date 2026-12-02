import {
  PageInkModel,
  POINT_STRIDE,
  resolvePointerAction,
  simplifyStroke,
  type EraseGesture,
  type InkChange,
  type InkInputState,
  type InkPreset,
  type InkTool,
  type InkToolChoice,
  type PointerAction,
  type PointerFacts,
  type Stroke,
} from '@reader/core';
import type { InkJournal } from './ink-journal';
import type { InkPalette } from './ink-paint';

export interface InkStyle {
  tool: InkTool;
  slot: number;
  /** Nominal width in page points. */
  width: number;
}

/** The toolbar's view of the tool state (T1.5.6); a new object only when something changed. */
export interface InkToolbarState {
  drawMode: boolean;
  tool: InkToolChoice;
  /** The tool that writes: the chosen one, or the last one before the eraser. */
  writing: InkTool;
  /** Palette slot (0–3) of the writing tool. */
  slot: number;
  /** Width preset of the writing tool: 0 thin, 1 thick. */
  size: 0 | 1;
  canUndo: boolean;
  canRedo: boolean;
}

/** What the toolbar remembers between sessions (a per-viewer convenience). */
export interface InkToolMemory {
  tool: InkToolChoice;
  /** The writing tool behind the eraser. */
  writing: InkTool;
  pen: { slot: number; size: 0 | 1 };
  highlighter: { slot: number; size: 0 | 1 };
}

/** `page` for changes that affect every page (theme colors, pressure curve). */
export const ALL_PAGES = -1;

/** What changed on a page: an edit (`change`), or the whole page (loaded, unloaded, restyled). */
export type InkListener = (page: number, change: InkChange | null) => void;

/** Eraser reach around the pointer path, in page points (about a fingertip on a letter page). */
export const ERASER_RADIUS = 6;

/** A page's ink is saved this long after its last change (§5.1 "debounced saves"). */
export const INK_SAVE_DELAY_MS = 1000;

/** Where pages' ink is stored: one record per page (`null` bytes = the page has no ink). */
export interface InkBackend {
  load(page: number): Promise<Uint8Array | null>;
  save(page: number, bytes: Uint8Array | null): Promise<void>;
}

export interface InkPersistence {
  backend: InkBackend;
  journal: InkJournal;
  onError: (err: unknown) => void;
  delayMs?: number;
}

/**
 * The open book's ink (§5), shared by every pane: tool state, the loaded pages' models, and
 * change notifications for the views that draw them. Imperative and React-free, so input and
 * drawing never go through React state (CLAUDE.md "No React state updates per frame").
 */
export class InkController {
  private readonly models = new Map<number, PageInkModel>();
  private readonly listeners = new Set<InkListener>();
  private readonly stateListeners = new Set<() => void>();
  private state: InkInputState = { drawMode: false, tool: 'pen', enabled: true };
  private penPresets: readonly InkPreset[];
  private highlighterPresets: readonly InkPreset[];
  /** Color and width per writing tool; `slot` unset = the first preset's color. */
  private choice: Record<InkTool, { slot?: number; size: 0 | 1 }> = {
    pen: { size: 0 },
    highlighter: { size: 0 },
  };
  private snapshot: InkToolbarState | null = null;
  /** The last tool that writes: what the eraser hands back to, and what a pen writes with. */
  private writing: InkTool = 'pen';
  /** The page edited last: where undo/redo act. */
  private lastPage: number | null = null;
  private look: { palette: InkPalette; pressureCurve: number } = {
    palette: { ink: [], highlight: [], blend: 'multiply' },
    pressureCurve: 1,
  };
  // ---- persistence (§5.1, T1.5.5) ----
  private readonly persist: InkPersistence | null;
  /** How many views show each page: ink is loaded while > 0. */
  private readonly shown = new Map<number, number>();
  /** Pages whose stored ink has been read (or that have no storage). */
  private readonly loaded = new Set<number>();
  private readonly loading = new Map<number, Promise<void>>();
  /** Saves in flight, chained per page so they land in order. */
  private readonly saving = new Map<number, Promise<void>>();
  /** The model and revision last saved (or loaded) per page: anything else is unsaved. */
  private readonly clean = new Map<number, { model: PageInkModel; rev: number }>();
  /** Pages whose stored record couldn't be read: never overwritten (it may be recoverable). */
  private readonly broken = new Set<number>();
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private journalTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    presets: { pen: readonly InkPreset[]; highlighter: readonly InkPreset[] },
    persist: InkPersistence | null = null,
  ) {
    this.penPresets = presets.pen;
    this.highlighterPresets = presets.highlighter;
    this.persist = persist;
    if (persist) {
      // Pages journaled by a session that was cut off: save them first; loads of those pages
      // wait for it (`saving`), so they read the newest ink.
      for (const [page, bytes] of persist.journal.entries()) this.queueSave(page, bytes, null);
    }
  }

  // ---- tool state ----

  inputState(): Readonly<InkInputState> {
    return this.state;
  }

  action(facts: PointerFacts): PointerAction {
    return resolvePointerAction(facts, this.state);
  }

  setDrawMode(on: boolean): void {
    if (this.state.drawMode === on) return;
    this.state = { ...this.state, drawMode: on };
    this.emitState();
  }

  toggleDrawMode(): void {
    this.setDrawMode(!this.state.drawMode);
  }

  setTool(tool: InkToolChoice): void {
    if (tool === 'pen' || tool === 'highlighter') this.writing = tool;
    if (this.state.tool === tool) return;
    this.state = { ...this.state, tool };
    this.emitState();
  }

  setPresets(presets: { pen: readonly InkPreset[]; highlighter: readonly InkPreset[] }): void {
    this.penPresets = presets.pen;
    this.highlighterPresets = presets.highlighter;
    this.emitState();
  }

  /** The palette slot (0–3) new strokes of the writing tool get. */
  setColor(slot: number): void {
    const c = this.choice[this.writing];
    if (this.slotOf(this.writing) === slot) return;
    this.choice = { ...this.choice, [this.writing]: { ...c, slot } };
    this.emitState();
  }

  /** Thin (0) or thick (1): the writing tool's width preset. */
  setSize(size: 0 | 1): void {
    const c = this.choice[this.writing];
    if (c.size === size) return;
    this.choice = { ...this.choice, [this.writing]: { ...c, size } };
    this.emitState();
  }

  /** The style a new stroke gets: the chosen tool, or the last writing tool while erasing. */
  style(): InkStyle {
    const tool = this.writing;
    const list = tool === 'pen' ? this.penPresets : this.highlighterPresets;
    const p = list[this.choice[tool].size] ?? list[0] ?? { width: tool === 'pen' ? 1 : 12 };
    return { tool, slot: this.slotOf(tool), width: p.width };
  }

  /**
   * The tool's color: chosen apart from the width, so "thick" doesn't switch to the second
   * preset's color. Unchosen = the first preset's.
   */
  private slotOf(tool: InkTool): number {
    const list = tool === 'pen' ? this.penPresets : this.highlighterPresets;
    return this.choice[tool].slot ?? list[0]?.slot ?? 0;
  }

  /** The toolbar's state; the same object until something in it changes (useSyncExternalStore). */
  toolbar(): InkToolbarState {
    if (this.snapshot) return this.snapshot;
    const m = this.lastPage === null ? undefined : this.models.get(this.lastPage);
    const style = this.style();
    this.snapshot = {
      drawMode: this.state.drawMode,
      tool: this.state.tool,
      writing: this.writing,
      slot: style.slot,
      size: this.choice[this.writing].size,
      canUndo: m?.canUndo ?? false,
      canRedo: m?.canRedo ?? false,
    };
    return this.snapshot;
  }

  /** Tool, colors and widths to restore next time. */
  memory(): InkToolMemory {
    const of = (t: InkTool) => ({ slot: this.slotOf(t), size: this.choice[t].size });
    return {
      tool: this.state.tool,
      writing: this.writing,
      pen: of('pen'),
      highlighter: of('highlighter'),
    };
  }

  restore(m: InkToolMemory): void {
    this.choice = { pen: { ...m.pen }, highlighter: { ...m.highlighter } };
    this.setTool(m.writing);
    this.setTool(m.tool);
    this.emitState();
  }

  /** Colors (theme) and pressure response: every page repaints when they change. */
  setLook(palette: InkPalette, pressureCurve: number): void {
    const p = this.look.palette;
    const same =
      p.blend === palette.blend &&
      p.ink.join() === palette.ink.join() &&
      p.highlight.join() === palette.highlight.join() &&
      this.look.pressureCurve === pressureCurve;
    if (same) return;
    this.look = { palette, pressureCurve };
    this.emit(ALL_PAGES, null);
  }

  palette(): InkPalette {
    return this.look.palette;
  }

  pressureCurve(): number {
    return this.look.pressureCurve;
  }

  /** Tool state changed (toolbar, `D`): views update their cursor, the toolbar its buttons. */
  onStateChange(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  // ---- pages ----

  /** The page's ink, created empty when nothing is loaded for it. */
  model(page: number): PageInkModel {
    let m = this.models.get(page);
    if (!m) {
      m = new PageInkModel();
      this.models.set(page, m);
    }
    return m;
  }

  strokes(page: number): readonly Stroke[] {
    return this.models.get(page)?.strokes() ?? [];
  }

  /** A view shows `page` (§5.1 "only visible pages' ink is loaded"). */
  show(page: number): void {
    const n = (this.shown.get(page) ?? 0) + 1;
    this.shown.set(page, n);
    if (n === 1 && !this.loaded.has(page)) this.load(page);
  }

  /** A view stopped showing `page`: once no view does, it's saved and dropped from memory. */
  hide(page: number): void {
    const n = (this.shown.get(page) ?? 0) - 1;
    if (n > 0) {
      this.shown.set(page, n);
      return;
    }
    this.shown.delete(page);
    if (!this.persist) return; // nowhere to save: keep it
    void this.flushPage(page).then(() => {
      if (this.shown.has(page) || this.loading.has(page) || this.dirty(page)) return;
      this.models.delete(page);
      this.loaded.delete(page);
      this.clean.delete(page);
      if (this.lastPage === page) {
        this.lastPage = null;
        this.emitState();
      }
    });
  }

  /**
   * Writes every unsaved page to the synchronous journal now (`pagehide`, hidden tab): an
   * IndexedDB save started now may not land before the page goes away.
   */
  journalNow(): void {
    if (this.journalTimer) clearTimeout(this.journalTimer);
    this.journalTimer = null;
    const persist = this.persist;
    if (!persist) return;
    for (const [page, m] of this.models) {
      if (this.dirty(page)) persist.journal.set(page, m.size > 0 ? m.encode() : null);
    }
  }

  /** Saves every unsaved page now. */
  async flush(): Promise<void> {
    await Promise.all([...this.models.keys()].map((p) => this.flushPage(p)));
  }

  /**
   * The view closing: journal and save what's unsaved now. The controller stays usable: React
   * StrictMode unmounts and remounts the same memoized controller, and a permanent "destroyed"
   * flag silently turned every later load and save into a no-op.
   */
  async close(): Promise<void> {
    this.journalNow();
    await this.flush(); // flushPage clears each page's pending timer
  }

  /** Whether `page` has changes not yet saved to IndexedDB. */
  dirty(page: number): boolean {
    const m = this.models.get(page);
    if (!m || !this.loaded.has(page) || this.broken.has(page)) return false;
    const c = this.clean.get(page);
    return !c || c.model !== m || c.rev !== m.revision;
  }

  private load(page: number): void {
    const persist = this.persist;
    if (!persist) {
      this.loaded.add(page);
      return;
    }
    if (this.loading.has(page)) return;
    const task = (async () => {
      await this.saving.get(page); // its own earlier save (a page dropped and shown again)
      let stored: PageInkModel | null = null;
      try {
        const bytes = await persist.backend.load(page);
        stored = bytes && bytes.length > 0 ? PageInkModel.decode(bytes) : null;
      } catch (err) {
        // Unreadable record: show what can be drawn now, never overwrite the stored one.
        this.broken.add(page);
        persist.onError(err);
      }
      const drawn = this.models.get(page);
      let model: PageInkModel;
      if (drawn && drawn.size > 0 && stored) {
        // Written on before the load finished: stored ink below, the new strokes on top.
        model = new PageInkModel([...stored.strokes(), ...drawn.strokes()]);
      } else model = drawn && drawn.size > 0 ? drawn : (stored ?? new PageInkModel());
      this.models.set(page, model);
      this.loaded.add(page);
      if (model === stored || (!stored && model.size === 0)) {
        this.clean.set(page, { model, rev: model.revision });
      } else this.changed(page);
      // Only pages with ink repaint: a full repaint of every page shown doubled the work of
      // opening a book (theme-switch bench: a 50 ms long task).
      if (model.size > 0) this.emit(page, null);
    })()
      .catch(persist.onError)
      .finally(() => this.loading.delete(page));
    this.loading.set(page, task);
  }

  /** A page was edited: save it after a pause, journal it right after this task. */
  private changed(page: number): void {
    if (!this.persist || !this.loaded.has(page)) return;
    const old = this.timers.get(page);
    if (old) clearTimeout(old);
    this.timers.set(
      page,
      setTimeout(() => void this.flushPage(page), this.persist.delayMs ?? INK_SAVE_DELAY_MS),
    );
    // Coalesced: an eraser drag changes the page on every move; one journal write per task.
    this.journalTimer ??= setTimeout(() => this.journalNow(), 0);
  }

  private flushPage(page: number): Promise<void> {
    const t = this.timers.get(page);
    if (t) clearTimeout(t);
    this.timers.delete(page);
    const m = this.models.get(page);
    if (!m || !this.dirty(page)) return this.saving.get(page) ?? Promise.resolve();
    return this.queueSave(page, m.size > 0 ? m.encode() : null, { model: m, rev: m.revision });
  }

  private queueSave(
    page: number,
    bytes: Uint8Array | null,
    state: { model: PageInkModel; rev: number } | null,
  ): Promise<void> {
    const persist = this.persist;
    if (!persist) return Promise.resolve();
    const before = this.saving.get(page) ?? Promise.resolve();
    const task: Promise<void> = before
      .then(() => persist.backend.save(page, bytes))
      .then(
        () => {
          if (state) this.clean.set(page, state);
          persist.journal.landed(page, bytes);
        },
        // Kept dirty and journaled: the next change, flush or session saves it again.
        (err: unknown) => persist.onError(err),
      )
      .finally(() => {
        if (this.saving.get(page) === task) this.saving.delete(page);
      });
    this.saving.set(page, task);
    return task;
  }

  /** A finished stroke from the input layer: thinned (§5.1) and added on top. */
  commit(page: number, points: Float32Array, style: InkStyle): Stroke | null {
    if (points.length < POINT_STRIDE) return null;
    const stroke = this.model(page).add({ ...style, points: simplifyStroke(points) });
    this.lastPage = page;
    this.changed(page);
    this.emit(page, { added: [stroke], removed: [], redraw: false });
    this.emitState(); // undo/redo availability (once per stroke, not per sample)
    return stroke;
  }

  /** An eraser drag on `page`; each move reports what it removed. */
  beginErase(page: number): EraseGesture {
    const gesture = this.model(page).beginErase();
    return {
      move: (ax, ay, bx, by, radius) => {
        const removed = gesture.move(ax, ay, bx, by, radius);
        if (removed.length > 0) {
          this.lastPage = page;
          this.changed(page);
          this.emit(page, { added: [], removed, redraw: true });
        }
        return removed;
      },
      end: () => {
        gesture.end();
        this.emitState(); // undo/redo availability
      },
    };
  }

  undo(): boolean {
    return this.step('undo');
  }

  redo(): boolean {
    return this.step('redo');
  }

  /** Views draw ink of pages they show; they re-draw a page on its changes. */
  subscribe(listener: InkListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private step(kind: 'undo' | 'redo'): boolean {
    const page = this.lastPage;
    const m = page === null ? undefined : this.models.get(page);
    if (page === null || !m) return false;
    const change = kind === 'undo' ? m.undo() : m.redo();
    if (!change) return false;
    this.changed(page);
    this.emit(page, change);
    this.emitState();
    return true;
  }

  private emit(page: number, change: InkChange | null): void {
    for (const l of this.listeners) l(page, change);
  }

  private emitState(): void {
    this.snapshot = null;
    for (const l of this.stateListeners) l();
  }
}
