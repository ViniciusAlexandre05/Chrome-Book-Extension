import {
  computeLayout,
  expandRange,
  fitWidthZoom,
  planRenders,
  positionAt,
  renderWidth,
  scrollTopFor,
  visibleRange,
  type PageLayout,
  type PageSize,
  type ViewPosition,
} from '@reader/core';
import type { RenderScheduler } from '../render/render-scheduler';

export interface ScrollerOptions {
  sizes: readonly PageSize[];
  scheduler: RenderScheduler;
  /** Canvas `filter` for drawing pages (theme recolor), see theme/page-colors-filter. */
  filter: string;
  /** CSS px between pages and around the book. */
  gap?: number;
  padding?: number;
  /** Where to start; defaults to the top of the first page. */
  initialPosition?: Pick<ViewPosition, 'page' | 'pageOffset'> | null;
  /** Pages to keep pre-rendered at low res (markers, Return point; §10.2). */
  bookmarkedPages?: () => readonly number[];
  /** Called (debounced) when the reader's place changes; also on destroy. */
  onPosition?: (position: ViewPosition) => void;
  /** Called once when the first page bitmap is on screen. */
  onFirstPaint?: () => void;
  /** Called when the page at the top of the view changes (0-based). Not per frame. */
  onPageChange?: (page: number) => void;
}

interface Slot {
  page: number;
  el: HTMLDivElement;
  canvas: HTMLCanvasElement;
  /** Width of the bitmap currently drawn (0 = blank placeholder). */
  drawnWidth: number;
}

const POSITION_DEBOUNCE_MS = 300;
/** Full-quality pass after this much scroll idle (§4 two-stage rendering). */
const IDLE_MS = 120;
/** Above this speed (CSS px per ms, ~1.5 screens/s) render the cheap stage first. */
const FAST_PX_PER_MS = 1.5;

/**
 * Virtualized continuous page list (PLAN.md §4). Imperative on purpose: scrolling never touches
 * React state (CLAUDE.md "No React state updates per frame"). Only visible pages ±1 have DOM
 * nodes; the scheduler renders what each frame needs, in priority order, into its budgeted cache,
 * and slots draw the best bitmap available (a low-res one while scrolling fast).
 */
export class PageScroller {
  private readonly container: HTMLElement;
  private readonly content: HTMLDivElement;
  private readonly slots = new Map<number, Slot>();
  private readonly scheduler: RenderScheduler;
  private readonly gap: number;
  private readonly padding: number;
  private readonly opts: ScrollerOptions;
  private sizes: readonly PageSize[];
  private layout: PageLayout;
  private filter: string;
  private frame = 0;
  private positionTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private painted = false;
  private destroyed = false;
  private readonly resizeObserver: ResizeObserver;
  private readonly unsubscribeReady: () => void;
  private lastWidth = 0;
  // Scroll speed tracking for two-stage rendering.
  private lastScrollTop = 0;
  private lastScrollTime = 0;
  private speed = 0;
  private direction: -1 | 0 | 1 = 0;
  private fast = false;
  private currentPage = -1;

  constructor(container: HTMLElement, options: ScrollerOptions) {
    this.container = container;
    this.opts = options;
    this.scheduler = options.scheduler;
    this.gap = options.gap ?? 12;
    this.padding = options.padding ?? 16;
    this.sizes = options.sizes;
    this.filter = options.filter;
    this.content = document.createElement('div');
    this.content.className = 'page-scroller__content';
    container.append(this.content);
    this.lastWidth = container.clientWidth;
    this.layout = this.computeLayout();
    this.content.style.height = `${this.layout.totalHeight}px`;
    if (options.initialPosition) {
      container.scrollTop = scrollTopFor(this.layout, options.initialPosition);
    }
    this.lastScrollTop = container.scrollTop;
    this.unsubscribeReady = this.scheduler.onReady((page) => {
      const slot = this.slots.get(page);
      if (slot) this.refresh(slot);
    });
    container.addEventListener('scroll', this.onScroll, { passive: true });
    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(container);
    this.update();
  }

  /** The reader's place right now (zoom-independent). */
  position(): ViewPosition {
    return positionAt(this.layout, this.container.scrollTop);
  }

  scrollToPosition(position: Pick<ViewPosition, 'page' | 'pageOffset'>): void {
    this.container.scrollTop = scrollTopFor(this.layout, position);
    this.update();
  }

  /** Page sizes changed (background measuring finished): relayout, keeping the place. */
  setSizes(sizes: readonly PageSize[]): void {
    const pos = this.position();
    this.sizes = sizes;
    this.relayout(pos);
  }

  /** Theme changed: redraw what's on screen from cached bitmaps (no re-render). */
  setFilter(filter: string): void {
    this.filter = filter;
    for (const slot of this.slots.values()) {
      slot.drawnWidth = 0; // force a redraw with the new filter
      this.refresh(slot);
    }
  }

  /** Live page slots (for tests: virtualization must keep this small). */
  slotCount(): number {
    return this.slots.size;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.flushPosition();
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.container.removeEventListener('scroll', this.onScroll);
    this.resizeObserver.disconnect();
    this.unsubscribeReady();
    for (const page of [...this.slots.keys()]) this.removeSlot(page);
    this.content.remove();
  }

  // ---- layout ----

  private computeLayout(): PageLayout {
    const width = Math.max(1, this.container.clientWidth - 2 * this.padding);
    return computeLayout(this.sizes, {
      zoom: fitWidthZoom(this.sizes, width),
      gap: this.gap,
      padding: this.padding,
    });
  }

  private relayout(keep: ViewPosition): void {
    this.layout = this.computeLayout();
    this.content.style.height = `${this.layout.totalHeight}px`;
    this.container.scrollTop = scrollTopFor(this.layout, keep);
    this.lastScrollTop = this.container.scrollTop;
    for (const slot of this.slots.values()) this.placeSlot(slot);
    this.update();
  }

  private onResize(): void {
    const width = this.container.clientWidth;
    if (width === this.lastWidth || this.destroyed) return;
    this.lastWidth = width;
    this.relayout(this.position());
  }

  // ---- scrolling ----

  private readonly onScroll = (): void => {
    const now = performance.now();
    const top = this.container.scrollTop;
    const dt = Math.max(1, now - this.lastScrollTime);
    const dy = top - this.lastScrollTop;
    // Exponential smoothing: one big jump (Page Down) shouldn't count as a fast fling.
    this.speed = this.speed * 0.6 + (Math.abs(dy) / dt) * 0.4;
    if (dy !== 0) this.direction = dy > 0 ? 1 : -1;
    this.lastScrollTop = top;
    this.lastScrollTime = now;
    this.fast = this.speed > FAST_PX_PER_MS;
    // One update per frame, however many scroll events arrive.
    if (!this.frame) this.frame = requestAnimationFrame(() => this.update());
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(this.onIdle, IDLE_MS);
    if (this.positionTimer) clearTimeout(this.positionTimer);
    this.positionTimer = setTimeout(() => this.flushPosition(), POSITION_DEBOUNCE_MS);
  };

  /** Scrolling settled: second stage, full quality for what's on screen. */
  private readonly onIdle = (): void => {
    this.idleTimer = null;
    this.speed = 0;
    this.fast = false;
    this.update();
  };

  private flushPosition(): void {
    if (this.positionTimer) clearTimeout(this.positionTimer);
    this.positionTimer = null;
    if (!this.destroyed) this.opts.onPosition?.(this.position());
  }

  // ---- per-frame update ----

  private dpr(): number {
    return window.devicePixelRatio || 1;
  }

  private aspect(page: number): number {
    const w = this.layout.widths[page] ?? 1;
    return (this.layout.heights[page] ?? w) / (w || 1);
  }

  private fullWidth = (page: number): number =>
    renderWidth(this.layout.widths[page] ?? 0, this.aspect(page), this.dpr(), 'full');

  private lowWidth = (page: number): number =>
    renderWidth(this.layout.widths[page] ?? 0, this.aspect(page), this.dpr(), 'low');

  private update(): void {
    this.frame = 0;
    if (this.destroyed) return;
    const visible = visibleRange(
      this.layout,
      this.container.scrollTop,
      this.container.clientHeight,
    );
    const keep = expandRange(visible, 1, this.layout.count);
    for (const page of [...this.slots.keys()]) {
      if (page < keep.first || page > keep.last) this.removeSlot(page);
    }
    for (let p = keep.first; p <= keep.last; p++) {
      if (!this.slots.has(p)) this.createSlot(p);
    }
    this.scheduler.setWanted(
      planRenders({
        first: visible.first,
        last: visible.last,
        count: this.layout.count,
        direction: this.direction,
        fast: this.fast,
        fullWidth: this.fullWidth,
        lowWidth: this.lowWidth,
        bookmarked: this.opts.bookmarkedPages?.() ?? [],
      }),
    );
    for (const slot of this.slots.values()) this.refresh(slot);
    this.reportCanvasPixels();
    // The page counted as "current": the one under a point a little below the top edge.
    const page = positionAt(
      this.layout,
      this.container.scrollTop + this.container.clientHeight * 0.25,
    ).page;
    if (page !== this.currentPage) {
      this.currentPage = page;
      this.opts.onPageChange?.(page);
    }
  }

  // ---- slots ----

  private createSlot(page: number): Slot {
    const el = document.createElement('div');
    el.className = 'page-scroller__page';
    el.dataset.page = String(page);
    const canvas = document.createElement('canvas');
    canvas.dataset.page = String(page);
    el.append(canvas);
    const slot: Slot = { page, el, canvas, drawnWidth: 0 };
    this.placeSlot(slot);
    this.content.append(el);
    this.slots.set(page, slot);
    return slot;
  }

  private placeSlot(slot: Slot): void {
    const w = this.layout.widths[slot.page] ?? 0;
    const h = this.layout.heights[slot.page] ?? 0;
    const contentWidth = Math.max(
      this.container.clientWidth,
      this.layout.maxWidth + 2 * this.padding,
    );
    const x = Math.max(this.padding, (contentWidth - w) / 2);
    // transform, not top/left: moving a slot never triggers layout of its siblings.
    slot.el.style.transform = `translate(${x}px, ${this.layout.tops[slot.page] ?? 0}px)`;
    slot.el.style.width = `${w}px`;
    slot.el.style.height = `${h}px`;
  }

  /** Draws the best cached bitmap for a slot if it's better than what's shown. */
  private refresh(slot: Slot): void {
    const best = this.scheduler.best(slot.page, this.fullWidth(slot.page));
    if (!best || best.width === slot.drawnWidth) return;
    const { bitmap } = best;
    const { canvas } = slot;
    if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
    }
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    // The GPU applies the theme while blitting; no CPU pixel work (§10.1).
    ctx.filter = this.filter;
    ctx.drawImage(bitmap, 0, 0);
    ctx.filter = 'none';
    slot.drawnWidth = best.width;
    this.reportCanvasPixels();
    if (!this.painted) {
      this.painted = true;
      this.opts.onFirstPaint?.();
    }
  }

  /** On-screen canvases share the render cache's budget (CLAUDE.md "Budget memory"). */
  private reportCanvasPixels(): void {
    let px = 0;
    for (const s of this.slots.values()) px += s.canvas.width * s.canvas.height;
    this.scheduler.setExternalPixels(px);
  }

  private removeSlot(page: number): void {
    const slot = this.slots.get(page);
    if (!slot) return;
    // Free the canvas backing store now rather than at GC (memory budget, §4).
    slot.canvas.width = slot.canvas.height = 0;
    slot.el.remove();
    this.slots.delete(page);
  }
}
