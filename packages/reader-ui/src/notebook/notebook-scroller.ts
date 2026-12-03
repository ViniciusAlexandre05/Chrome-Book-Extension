import {
  computeLayout,
  placeEquationEmbed,
  expandRange,
  notebookZoom,
  positionAt,
  scrollTopFor,
  strokeOutline,
  templateRules,
  visibleRange,
  type InkChange,
  type NotebookTemplate,
  type PageLayout,
  type Embed,
  type EquationDrop,
  type PageSize,
  type SelectTool,
  type ViewPosition,
} from '@reader/core';
import { ALL_PAGES, type InkController, type InkStyle } from '../ink/ink-controller';
import { InkInput, type InkMapper, type WetInk } from '../ink/ink-input';
import { outlinePath, paintInk, strokeColor } from '../ink/ink-paint';
import type { SelectSink } from '../ink/page-select';
import type { NotebookEmbedStore, NotebookTextStore } from './notebook-page-store';
import { PageTextLayer } from './page-text-layer';
import { PageEmbedLayer } from './page-embed-layer';
import type { SplitBridge } from '../split/split-bridge';

/** Space between pages and around them, CSS px (as the book view). */
const GAP = 16;
const PADDING = 16;
/** Pages kept mounted beyond the visible ones (§4 "visible ±1"). */
const OVERSCAN = 1;
/** A text-tool press that moves less than this (page points) is a tap: it places a box. */
const TAP_SLOP = 8;

export interface NotebookScrollerOptions {
  ink: InkController;
  pageSize: PageSize;
  template: NotebookTemplate;
  pageCount: number;
  /** Typed text (T2.5.2); without it the pages have ink only. */
  text?: NotebookTextStore;
  /** Equation embeds (T2.5.4), drawn from the book open beside the notebook (`bridge`). */
  embeds?: NotebookEmbedStore;
  bridge?: SplitBridge | null;
  /** An embed from a book that isn't open beside the notebook was tapped. */
  onEmbedAway?: (embed: Embed) => void;
  initialPosition?: Pick<ViewPosition, 'page' | 'pageOffset'>;
  /** The page counted as current changed (a quarter down the viewport). */
  onPageChange?: (page: number) => void;
  /** The place to keep (scrolling settled, or the view closing). */
  onPosition?: (position: ViewPosition) => void;
}

interface Slot {
  page: number;
  el: HTMLDivElement;
  /** Created when the page first has ink: an empty page costs no pixels (§4 memory budget). */
  canvas: HTMLCanvasElement | null;
  text: PageTextLayer | null;
  embeds: PageEmbedLayer | null;
}

interface Wet {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  page: number;
  style: InkStyle;
  left: number;
  top: number;
}

/**
 * A notebook's pages (§9.3–9.4, T2.5.1): a virtualized vertical list like the book's pages, the
 * template ruled by CSS (no pixels), each page's ink baked into one canvas. Input goes through
 * the same `InkInput` as book pages; this class maps client points to notebook pages and draws
 * the wet stroke. Imperative, React-free (CLAUDE.md "No React state updates per frame").
 */
export class NotebookScroller implements InkMapper, WetInk, SelectSink {
  private readonly content: HTMLDivElement;
  private readonly slots = new Map<number, Slot>();
  private layout: PageLayout;
  private count: number;
  private frame = 0;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private origin = { x: 0, y: 0 };
  private currentPage = -1;
  private lastWidth = -1;
  private wet: Wet | null = null;
  private tap: { page: number; x: number; y: number; moved: boolean } | null = null;
  private readonly unsubscribeText: () => void;
  private readonly unsubscribeEmbeds: () => void;
  private readonly unsubscribeBook: () => void;
  private readonly input: InkInput;
  private readonly resize: ResizeObserver;
  private readonly unsubscribeInk: () => void;
  private destroyed = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly opts: NotebookScrollerOptions,
  ) {
    this.count = opts.pageCount;
    this.content = document.createElement('div');
    this.content.className = 'nb-scroller__content';
    container.append(this.content);
    this.layout = this.computeLayout();
    this.applyLayout();
    if (opts.initialPosition) container.scrollTop = scrollTopFor(this.layout, opts.initialPosition);
    container.addEventListener('scroll', this.onScroll, { passive: true });
    this.resize = new ResizeObserver(() => this.relayout());
    this.resize.observe(container);
    this.input = new InkInput(container, this, opts.ink, this, opts.text ? this : null);
    this.unsubscribeText =
      opts.text?.subscribe((page) => this.slots.get(page)?.text?.render()) ?? (() => {});
    this.unsubscribeEmbeds =
      opts.embeds?.subscribe((page) => this.slots.get(page)?.embeds?.render()) ?? (() => {});
    // Another book beside the notebook (or a theme change): embeds draw from it, or show tags.
    this.unsubscribeBook =
      opts.bridge?.onBook(() => {
        for (const slot of this.slots.values()) slot.embeds?.render();
      }) ?? (() => {});
    container.addEventListener('click', this.onClick);
    this.unsubscribeInk = opts.ink.subscribe((page, change) => {
      if (page === ALL_PAGES) {
        for (const slot of this.slots.values()) this.paint(slot, null);
        return;
      }
      const slot = this.slots.get(page);
      if (slot) this.paint(slot, change);
    });
    this.measureOrigin();
    this.update();
  }

  get pageCount(): number {
    return this.count;
  }

  /** Pages were added or removed: lay out again, keeping the place. */
  setPageCount(count: number): void {
    if (count === this.count) return;
    const place = positionAt(this.layout, this.container.scrollTop);
    this.count = count;
    // Indexes moved: every mounted page may now show another page's ink.
    for (const slot of [...this.slots.values()]) this.dropSlot(slot);
    this.layout = this.computeLayout();
    this.applyLayout();
    this.container.scrollTop = scrollTopFor(this.layout, place);
    this.update();
  }

  scrollToPage(page: number): void {
    this.container.scrollTop = scrollTopFor(this.layout, { page, pageOffset: 0 });
    this.update();
  }

  position(): ViewPosition {
    return positionAt(this.layout, this.container.scrollTop);
  }

  /** Mounted page slots (tests: virtualization keeps this small). */
  slotCount(): number {
    return this.slots.size;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.opts.onPosition?.(this.position());
    cancelAnimationFrame(this.frame);
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.container.removeEventListener('scroll', this.onScroll);
    this.resize.disconnect();
    this.unsubscribeInk();
    this.unsubscribeText();
    this.unsubscribeEmbeds();
    this.unsubscribeBook();
    this.container.removeEventListener('click', this.onClick);
    this.input.destroy();
    for (const slot of [...this.slots.values()]) this.dropSlot(slot);
    if (this.wet) this.wet.canvas.width = this.wet.canvas.height = 0;
    this.content.remove();
  }

  // ---- layout ----

  private computeLayout(): PageLayout {
    const width = this.container.clientWidth - 2 * PADDING;
    const zoom = notebookZoom(width, this.opts.pageSize[0]);
    const sizes = Array.from({ length: this.count }, () => this.opts.pageSize);
    return computeLayout(sizes, { zoom, gap: GAP, padding: PADDING });
  }

  private applyLayout(): void {
    const l = this.layout;
    this.content.style.height = `${l.totalHeight}px`;
    // Ruling in CSS px for this zoom (the template is drawn by CSS backgrounds, §10.1 tokens).
    const rules = templateRules(this.opts.template);
    this.container.dataset.template = this.opts.template;
    this.container.style.setProperty('--nb-rule', `${rules.spacing * l.zoom}px`);
    this.container.style.setProperty('--nb-top', `${rules.top * l.zoom}px`);
    for (const slot of this.slots.values()) this.place(slot);
  }

  private relayout(): void {
    const w = this.container.clientWidth;
    this.measureOrigin();
    if (w === this.lastWidth) return;
    this.lastWidth = w;
    const place = positionAt(this.layout, this.container.scrollTop);
    this.layout = this.computeLayout();
    this.applyLayout();
    this.container.scrollTop = scrollTopFor(this.layout, place);
    for (const slot of this.slots.values()) this.paint(slot, null);
    this.update();
  }

  private slotX(page: number): number {
    return Math.max(PADDING, (this.container.clientWidth - (this.layout.widths[page] ?? 0)) / 2);
  }

  private measureOrigin(): void {
    const r = this.container.getBoundingClientRect();
    this.origin = { x: r.left + this.container.clientLeft, y: r.top + this.container.clientTop };
  }

  private readonly onScroll = (): void => {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.update());
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null;
      this.opts.onPosition?.(this.position());
    }, 400);
  };

  private update(): void {
    this.frame = 0;
    if (this.destroyed) return;
    const top = this.container.scrollTop;
    const range = expandRange(
      visibleRange(this.layout, top, this.container.clientHeight),
      OVERSCAN,
      this.count,
    );
    for (const slot of [...this.slots.values()]) {
      if (slot.page < range.first || slot.page > range.last) this.dropSlot(slot);
    }
    for (let p = range.first; p <= range.last; p++) if (!this.slots.has(p)) this.addSlot(p);
    const page = positionAt(this.layout, top + this.container.clientHeight * 0.25).page;
    if (page !== this.currentPage && this.count > 0) {
      this.currentPage = page;
      this.opts.onPageChange?.(page);
    }
  }

  // ---- slots ----

  private addSlot(page: number): void {
    const el = document.createElement('div');
    el.className = 'nb-page';
    el.dataset.page = String(page);
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', `Notebook page ${page + 1}`);
    const store = this.opts.text;
    const text = store
      ? new PageTextLayer(el, page, {
          store,
          pageSize: this.opts.pageSize,
          zoom: () => this.layout.zoom,
        })
      : null;
    const embedStore = this.opts.embeds;
    const embeds = embedStore
      ? new PageEmbedLayer(el, page, {
          store: embedStore,
          zoom: () => this.layout.zoom,
          bridge: this.opts.bridge ?? null,
          onAway: (e) => this.opts.onEmbedAway?.(e),
        })
      : null;
    const slot: Slot = { page, el, canvas: null, text, embeds };
    this.slots.set(page, slot);
    this.place(slot);
    this.content.append(el);
    this.opts.ink.show(page); // loads the page's ink; a "loaded" change paints it
    this.paint(slot, null);
    store?.show(page); // its text, likewise (render runs now if it's already loaded)
    text?.render();
    embedStore?.show(page);
    embeds?.render();
  }

  private dropSlot(slot: Slot): void {
    this.slots.delete(slot.page);
    this.opts.ink.hide(slot.page);
    if (slot.canvas) slot.canvas.width = slot.canvas.height = 0; // free the pixels now
    slot.text?.destroy();
    slot.embeds?.destroy();
    slot.el.remove();
  }

  private place(slot: Slot): void {
    const l = this.layout;
    const s = slot.el.style;
    s.width = `${l.widths[slot.page] ?? 0}px`;
    s.height = `${l.heights[slot.page] ?? 0}px`;
    s.transform = `translate(${this.slotX(slot.page)}px, ${l.tops[slot.page] ?? 0}px)`;
    slot.text?.layout();
    slot.embeds?.layout();
  }

  /** Ink on a page: strokes added on top are drawn on top; anything else repaints the page. */
  private paint(slot: Slot, change: InkChange | null): void {
    const ink = this.opts.ink;
    const strokes = ink.strokes(slot.page);
    if (strokes.length > 0) slot.el.dataset.inkStrokes = String(strokes.length);
    else delete slot.el.dataset.inkStrokes;
    if (strokes.length === 0 && !slot.canvas) return;
    const canvas = slot.canvas ?? this.makeCanvas(slot);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = Math.round((this.layout.widths[slot.page] ?? 0) * this.dpr());
    const h = Math.round((this.layout.heights[slot.page] ?? 0) * this.dpr());
    const resized = canvas.width !== w || canvas.height !== h;
    if (resized) {
      canvas.width = w;
      canvas.height = h;
    }
    const t = { scale: w / this.opts.pageSize[0], dx: 0, dy: 0 };
    if (change && !change.redraw && !resized) {
      paintInk(ctx, change.added, ink.palette(), ink.pressureCurve(), t, 'as-given');
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    paintInk(ctx, strokes, ink.palette(), ink.pressureCurve(), t);
  }

  private makeCanvas(slot: Slot): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.className = 'nb-page__ink';
    slot.el.append(canvas);
    slot.canvas = canvas;
    return canvas;
  }

  private dpr(): number {
    return window.devicePixelRatio || 1;
  }

  // ---- ink mapping (InkMapper) ----

  pageAt(clientX: number, clientY: number): { page: number; x: number; y: number } | null {
    const cx = clientX - this.origin.x + this.container.scrollLeft;
    const cy = clientY - this.origin.y + this.container.scrollTop;
    if (this.count === 0) return null;
    const page = positionAt(this.layout, cy).page;
    const top = this.layout.tops[page] ?? 0;
    const x0 = this.slotX(page);
    const w = this.layout.widths[page] ?? 0;
    const h = this.layout.heights[page] ?? 0;
    if (cx < x0 || cx > x0 + w || cy < top || cy > top + h) return null;
    return { page, ...this.toPage(page, clientX, clientY) };
  }

  toPage(page: number, clientX: number, clientY: number): { x: number; y: number } {
    const cx = clientX - this.origin.x + this.container.scrollLeft;
    const cy = clientY - this.origin.y + this.container.scrollTop;
    const z = this.layout.zoom || 1;
    return { x: (cx - this.slotX(page)) / z, y: (cy - (this.layout.tops[page] ?? 0)) / z };
  }

  // ---- typed text (SelectSink: the text tool with a pen or the mouse) ----

  begin(tool: SelectTool, page: number, x: number, y: number): void {
    this.tap = tool === 'text' ? { page, x, y, moved: false } : null;
  }

  move(x: number, y: number): void {
    const t = this.tap;
    if (t && Math.hypot(x - t.x, y - t.y) > TAP_SLOP) t.moved = true;
  }

  end(): void {
    const t = this.tap;
    this.tap = null;
    if (t && !t.moved) this.slots.get(t.page)?.text?.place(t.x, t.y);
  }

  cancel(): void {
    this.tap = null;
  }

  /** A finger tap with the text tool places a box too (fingers otherwise scroll, so no InkInput). */
  private readonly onClick = (e: MouseEvent): void => {
    if (!this.opts.text || this.opts.ink.inputState().tool !== 'text') return;
    if ((e as PointerEvent).pointerType !== 'touch') return; // pens and the mouse: begin/end
    if (e.target instanceof Element && e.target.closest('.nb-text, .nb-embed')) return;
    const hit = this.pageAt(e.clientX, e.clientY);
    if (hit) this.slots.get(hit.page)?.text?.place(hit.x, hit.y);
  };

  // ---- equation drops (T2.5.4) ----

  /**
   * An equation dropped at a client point: an embed centered there, on the page under it (or,
   * between pages, the current one). False if no page could take it (still loading).
   */
  dropEquation(drop: EquationDrop, clientX: number, clientY: number): boolean {
    const store = this.opts.embeds;
    if (!store || this.count === 0) return false;
    const hit = this.pageAt(clientX, clientY) ?? this.middleOf(Math.max(0, this.currentPage));
    const items = store.items(hit.page);
    const slot = this.slots.get(hit.page);
    if (!items || !slot) return false;
    store.set(hit.page, [...items, placeEquationEmbed(drop, this.opts.pageSize, hit.x, hit.y)]);
    slot.embeds?.render();
    return true;
  }

  private middleOf(page: number): { page: number; x: number; y: number } {
    const [pw, ph] = this.opts.pageSize;
    return { page, x: pw / 2, y: ph / 2 };
  }

  // ---- wet layer (WetInk) ----

  beginWet(page: number, style: InkStyle): void {
    const c = this.container;
    const dpr = this.dpr();
    let wet = this.wet;
    if (!wet) {
      const canvas = document.createElement('canvas');
      canvas.className = 'nb-scroller__wet';
      // Low-latency path where the GPU supports it; correctness never depends on it.
      const ctx = canvas.getContext('2d', { desynchronized: true });
      if (!ctx) return;
      this.content.append(canvas);
      wet = { canvas, ctx, page, style, left: 0, top: 0 };
      this.wet = wet;
    }
    wet.page = page;
    wet.style = style;
    wet.left = c.scrollLeft;
    wet.top = c.scrollTop;
    const w = Math.max(1, Math.round(c.clientWidth * dpr));
    const h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (wet.canvas.width !== w || wet.canvas.height !== h) {
      wet.canvas.width = w;
      wet.canvas.height = h;
    }
    const cs = wet.canvas.style;
    cs.width = `${c.clientWidth}px`;
    cs.height = `${c.clientHeight}px`;
    cs.transform = `translate(${wet.left}px, ${wet.top}px)`;
    cs.mixBlendMode = style.tool === 'highlighter' ? this.opts.ink.palette().blend : 'normal';
    cs.display = 'block';
  }

  updateWet(points: Float32Array, length: number, predicted: Float32Array): void {
    const wet = this.wet;
    if (!wet) return;
    let all = points;
    let n = length;
    if (predicted.length > 0) {
      all = new Float32Array(length + predicted.length);
      all.set(points.subarray(0, length));
      all.set(predicted, length);
      n = all.length;
    }
    const ink = this.opts.ink;
    const outline = strokeOutline(
      wet.style.tool,
      wet.style.width,
      all,
      { pressureCurve: ink.pressureCurve(), last: false },
      n,
    );
    const { ctx, canvas, page } = wet;
    // Drawn now, in the input handler: no extra frame of waiting (§10.2 pen latency).
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const dpr = this.dpr();
    const z = this.layout.zoom;
    const left = this.slotX(page);
    const top = this.layout.tops[page] ?? 0;
    ctx.setTransform(z * dpr, 0, 0, z * dpr, (left - wet.left) * dpr, (top - wet.top) * dpr);
    ctx.fillStyle = strokeColor(ink.palette(), wet.style.tool, wet.style.slot);
    ctx.fill(outlinePath(outline));
  }

  endWet(): void {
    const wet = this.wet;
    if (!wet) return;
    wet.ctx.setTransform(1, 0, 0, 1, 0, 0);
    wet.ctx.clearRect(0, 0, wet.canvas.width, wet.canvas.height);
    wet.canvas.style.display = 'none';
  }
}
