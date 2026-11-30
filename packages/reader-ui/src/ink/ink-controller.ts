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
import type { InkPalette } from './ink-paint';

export interface InkStyle {
  tool: InkTool;
  slot: number;
  /** Nominal width in page points. */
  width: number;
}

/** `page` for changes that affect every page (theme colors, pressure curve). */
export const ALL_PAGES = -1;

/** What changed on a page: an edit (`change`), or the whole page (loaded, unloaded, restyled). */
export type InkListener = (page: number, change: InkChange | null) => void;

/** Eraser reach around the pointer path, in page points (about a fingertip on a letter page). */
export const ERASER_RADIUS = 6;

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
  private preset: Record<InkTool, number> = { pen: 0, highlighter: 0 };
  /** The last tool that writes: what the eraser hands back to, and what a pen writes with. */
  private writing: InkTool = 'pen';
  /** The page edited last: where undo/redo act. */
  private lastPage: number | null = null;
  private look: { palette: InkPalette; pressureCurve: number } = {
    palette: { ink: [], highlight: [], blend: 'multiply' },
    pressureCurve: 1,
  };

  constructor(presets: { pen: readonly InkPreset[]; highlighter: readonly InkPreset[] }) {
    this.penPresets = presets.pen;
    this.highlighterPresets = presets.highlighter;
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
    if (tool !== 'eraser') this.writing = tool;
    if (this.state.tool === tool) return;
    this.state = { ...this.state, tool };
    this.emitState();
  }

  setPresets(presets: { pen: readonly InkPreset[]; highlighter: readonly InkPreset[] }): void {
    this.penPresets = presets.pen;
    this.highlighterPresets = presets.highlighter;
    this.emitState();
  }

  /** The style a new stroke gets: the chosen tool, or the last writing tool while erasing. */
  style(): InkStyle {
    const tool = this.state.tool === 'eraser' ? this.writing : this.state.tool;
    const list = tool === 'pen' ? this.penPresets : this.highlighterPresets;
    const p = list[this.preset[tool]] ?? list[0] ?? { slot: 0, width: tool === 'pen' ? 1 : 12 };
    return { tool, slot: p.slot, width: p.width };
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

  /** A finished stroke from the input layer: thinned (§5.1) and added on top. */
  commit(page: number, points: Float32Array, style: InkStyle): Stroke | null {
    if (points.length < POINT_STRIDE) return null;
    const stroke = this.model(page).add({ ...style, points: simplifyStroke(points) });
    this.lastPage = page;
    this.emit(page, { added: [stroke], removed: [], redraw: false });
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
          this.emit(page, { added: [], removed, redraw: true });
        }
        return removed;
      },
      end: () => gesture.end(),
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
    this.emit(page, change);
    return true;
  }

  private emit(page: number, change: InkChange | null): void {
    for (const l of this.listeners) l(page, change);
  }

  private emitState(): void {
    for (const l of this.stateListeners) l();
  }
}
