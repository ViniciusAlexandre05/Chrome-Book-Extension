import {
  computeLayout,
  expandRange,
  fitWidthZoom,
  positionAt,
  scrollTopFor,
  visibleRange,
  type PageLayout,
  type PageSize,
  type ViewPosition,
} from '@reader/core';

/** Where page bitmaps come from (the render scheduler/cache, T1.1.4). */
export interface PageSource {
  /**
   * A bitmap of page `page` about `deviceWidth` device px wide, in the page's own colors. The
   * caller owns the bitmap until it calls `release` with it.
   */
  render(page: number, deviceWidth: number, signal: AbortSignal): Promise<ImageBitmap>;
  release(page: number, bitmap: ImageBitmap): void;
}

export interface ScrollerOptions {
  sizes: readonly PageSize[];
  source: PageSource;
  /** Canvas `filter` for drawing pages (theme recolor), see theme/page-colors-filter. */
  filter: string;
  /** CSS px between pages and around the book. */
  gap?: number;
  padding?: number;
  /** Where to start; defaults to the top of the first page. */
  initialPosition?: Pick<ViewPosition, 'page' | 'pageOffset'> | null;
  /** Called (debounced) when the reader's place changes; also on destroy. */
  onPosition?: (position: ViewPosition) => void;
  /** Called once when the first page bitmap is on screen. */
  onFirstPaint?: () => void;
  /** Render failures, for the dev log / a calm toast. Never thrown. */
  onError?: (err: unknown) => void;
}

interface Slot {
  page: number;
  el: HTMLDivElement;
  canvas: HTMLCanvasElement;
  bitmap: ImageBitmap | null;
  /** Device width the bitmap was requested at; re-render when the zoom changes it. */
  renderedWidth: number;
  abort: AbortController | null;
}

/** Sharper than 2× costs memory without visible gain (§4). */
const MAX_DPR = 2;
const POSITION_DEBOUNCE_MS = 300;

/**
 * Virtualized continuous page list (PLAN.md §4). Imperative on purpose: scrolling never touches
 * React state (CLAUDE.md "No React state updates per frame"). Only visible pages ±1 have DOM
 * nodes; everything else is the height of one spacer element.
 */
export class PageScroller {
  private readonly container: HTMLElement;
  private readonly content: HTMLDivElement;
  private readonly slots = new Map<number, Slot>();
  private readonly opts: Required<
    Omit<ScrollerOptions, 'initialPosition' | 'onPosition' | 'onFirstPaint' | 'onError'>
  > &
    Pick<ScrollerOptions, 'onPosition' | 'onFirstPaint' | 'onError'>;
  private sizes: readonly PageSize[];
  private layout: PageLayout;
  private filter: string;
  private frame = 0;
  private positionTimer: ReturnType<typeof setTimeout> | null = null;
  private painted = false;
  private destroyed = false;
  private readonly resizeObserver: ResizeObserver;
  private lastWidth = 0;

  constructor(container: HTMLElement, options: ScrollerOptions) {
    this.container = container;
    this.opts = { gap: 12, padding: 16, ...options };
    this.sizes = options.sizes;
    this.filter = options.filter;
    this.content = document.createElement('div');
    this.content.className = 'page-scroller__content';
    container.append(this.content);
    this.lastWidth = container.clientWidth;
    this.layout = this.computeLayout();
    this.applyContentSize();
    if (options.initialPosition) {
      container.scrollTop = scrollTopFor(this.layout, options.initialPosition);
    }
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

  /** Theme changed: redraw what's on screen from the bitmaps we have (no re-render). */
  setFilter(filter: string): void {
    this.filter = filter;
    for (const slot of this.slots.values()) this.draw(slot);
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
    this.container.removeEventListener('scroll', this.onScroll);
    this.resizeObserver.disconnect();
    for (const page of [...this.slots.keys()]) this.removeSlot(page);
    this.content.remove();
  }

  // ---- internals ----

  private computeLayout(): PageLayout {
    const width = Math.max(1, this.container.clientWidth - 2 * this.opts.padding);
    return computeLayout(this.sizes, {
      zoom: fitWidthZoom(this.sizes, width),
      gap: this.opts.gap,
      padding: this.opts.padding,
    });
  }

  private applyContentSize(): void {
    this.content.style.height = `${this.layout.totalHeight}px`;
  }

  private relayout(keep: ViewPosition): void {
    this.layout = this.computeLayout();
    this.applyContentSize();
    this.container.scrollTop = scrollTopFor(this.layout, keep);
    for (const slot of this.slots.values()) this.placeSlot(slot);
    this.update();
  }

  private onResize(): void {
    const width = this.container.clientWidth;
    if (width === this.lastWidth || this.destroyed) return;
    this.lastWidth = width;
    this.relayout(this.position());
  }

  private readonly onScroll = (): void => {
    // One layout pass per frame, however many scroll events arrive.
    if (!this.frame) this.frame = requestAnimationFrame(() => this.update());
    if (this.positionTimer) clearTimeout(this.positionTimer);
    this.positionTimer = setTimeout(() => this.flushPosition(), POSITION_DEBOUNCE_MS);
  };

  private flushPosition(): void {
    if (this.positionTimer) clearTimeout(this.positionTimer);
    this.positionTimer = null;
    if (!this.destroyed) this.opts.onPosition?.(this.position());
  }

  private update(): void {
    this.frame = 0;
    if (this.destroyed) return;
    const visible = visibleRange(
      this.layout,
      this.container.scrollTop,
      this.container.clientHeight,
    );
    const want = expandRange(visible, 1, this.layout.count);
    for (const page of [...this.slots.keys()]) {
      if (page < want.first || page > want.last) this.removeSlot(page);
    }
    // Visible pages first, then the ±1 neighbours (render order = request order).
    const order: number[] = [];
    for (let p = visible.first; p <= visible.last; p++) order.push(p);
    if (want.last > visible.last) order.push(want.last);
    if (want.first < visible.first) order.push(want.first);
    for (const page of order) {
      let slot = this.slots.get(page);
      if (!slot) slot = this.createSlot(page);
      this.ensureRendered(slot);
    }
  }

  private deviceWidth(page: number): number {
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    return Math.max(1, Math.round((this.layout.widths[page] ?? 0) * dpr));
  }

  private createSlot(page: number): Slot {
    const el = document.createElement('div');
    el.className = 'page-scroller__page';
    el.dataset.page = String(page);
    const canvas = document.createElement('canvas');
    canvas.dataset.page = String(page);
    el.append(canvas);
    const slot: Slot = { page, el, canvas, bitmap: null, renderedWidth: 0, abort: null };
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
      this.layout.maxWidth + 2 * this.opts.padding,
    );
    const x = Math.max(this.opts.padding, (contentWidth - w) / 2);
    // transform, not top/left: moving a slot never triggers layout of its siblings.
    slot.el.style.transform = `translate(${x}px, ${this.layout.tops[slot.page] ?? 0}px)`;
    slot.el.style.width = `${w}px`;
    slot.el.style.height = `${h}px`;
  }

  private ensureRendered(slot: Slot): void {
    const width = this.deviceWidth(slot.page);
    if (slot.abort || (slot.bitmap && slot.renderedWidth === width)) return;
    const abort = new AbortController();
    slot.abort = abort;
    slot.renderedWidth = width;
    this.opts.source.render(slot.page, width, abort.signal).then(
      (bitmap) => {
        if (abort.signal.aborted || this.slots.get(slot.page) !== slot) {
          this.opts.source.release(slot.page, bitmap);
          return;
        }
        slot.abort = null;
        if (slot.bitmap) this.opts.source.release(slot.page, slot.bitmap);
        slot.bitmap = bitmap;
        this.draw(slot);
      },
      (err: unknown) => {
        if (abort.signal.aborted) return;
        slot.abort = null;
        slot.renderedWidth = 0;
        this.opts.onError?.(err);
      },
    );
  }

  private draw(slot: Slot): void {
    const { bitmap, canvas } = slot;
    if (!bitmap) return;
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
    if (!this.painted) {
      this.painted = true;
      this.opts.onFirstPaint?.();
    }
  }

  private removeSlot(page: number): void {
    const slot = this.slots.get(page);
    if (!slot) return;
    slot.abort?.abort();
    if (slot.bitmap) this.opts.source.release(page, slot.bitmap);
    // Free the canvas backing store now rather than at GC (memory budget, §4).
    slot.canvas.width = slot.canvas.height = 0;
    slot.el.remove();
    this.slots.delete(page);
  }
}
