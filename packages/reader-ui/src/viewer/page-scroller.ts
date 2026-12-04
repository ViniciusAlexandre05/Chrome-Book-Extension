import {
  MAX_DPR,
  NO_CROP,
  PRIORITY,
  clampZoom,
  computeLayout,
  croppedSize,
  expandRange,
  fitPageZoom,
  fitWidthZoom,
  type SpreadMode,
  type PagingMode,
  turnTarget,
  pixelExactCss,
  planRenders,
  positionAt,
  renderWidth,
  scrollLeftForZoom,
  scrollTopFor,
  scrollTopForZoom,
  snapClip,
  snapToDevice,
  strokeOutline,
  visiblePageRect,
  visibleRange,
  wholeRows,
  wheelZoomFactor,
  type Crop,
  type InkChange,
  type Stroke,
  type PageLayout,
  type PageSize,
  type RenderClip,
  type ViewPosition,
  type WantedRender,
  type ZoomMode,
} from '@reader/core';
import { ALL_PAGES, type InkController, type InkStyle } from '../ink/ink-controller';
import { InkInput, type InkMapper, type WetInk } from '../ink/ink-input';
import { PageSelect, type SelectHandler, type SelectMapper } from '../ink/page-select';
import { outlinePath, paintInk, strokeColor, type InkTransform } from '../ink/ink-paint';
import type { RenderScheduler } from '../render/render-scheduler';

export interface ScrollerOptions {
  /** Copy text and snip tools (T2.8.5–T2.8.6). */
  select?: SelectHandler;
  sizes: readonly PageSize[];
  scheduler: RenderScheduler;
  /** This scroller's name in the shared scheduler (split panes, T1.4.1). Default 'primary'. */
  owner?: string;
  /** Whole-page bitmap cap in device pixels (core `MAX_PAGE_PIXELS` by device class). */
  maxPagePixels?: number;
  /** Canvas `filter` for drawing pages (theme recolor), see theme/page-colors-filter. */
  filter: string;
  /** CSS px between pages and around the book. */
  gap?: number;
  /** Two-page spreads (T1.7.2b, `page.spread`). Default: one page per row. */
  spread?: SpreadMode;
  /** How pages move (T1.7.2c, `page.layout`). Default: continuous scrolling. */
  paging?: PagingMode;
  padding?: number;
  /** Where to start; defaults to the top of the first page. */
  initialPosition?: Pick<ViewPosition, 'page' | 'pageOffset'> | null;
  /** Starting zoom; defaults to fit width. */
  initialZoom?: ZoomMode;
  /** Trim margins (T1.1.7): the crop of each page, as fractions. Defaults to none. */
  crop?: (page: number) => Crop;
  /** Pages to keep pre-rendered at low res (markers, Return point; §10.2). */
  bookmarkedPages?: () => readonly number[];
  /** Called (debounced) when the reader's place changes; also on destroy. */
  onPosition?: (position: ViewPosition) => void;
  /** A page bitmap was drawn: `sharp` once it is at full resolution (bench: marker-jump). */
  onPageDrawn?: (page: number, sharp: boolean) => void;
  /** Called once when the first page bitmap is on screen. */
  onFirstPaint?: () => void;
  /** Called when the page at the top of the view changes (0-based). Not per frame. */
  onPageChange?: (page: number) => void;
  /** Equation reference hotspots of a page (§3.3), page-space rects (points, top-left). */
  links?: (page: number) => readonly PageLink[];
  /** A hotspot was activated (click or Enter). */
  onLink?: (label: string, page: number) => void;
  /** The pointer entered (rect) or left (null) a hotspot: equation previews (§13.2). */
  onLinkHover?: (label: string, page: number, rect: DOMRect | null) => void;
  /** Called when the zoom (mode or value) changes. */
  onZoomChange?: (mode: ZoomMode, zoom: number) => void;
  /** The book's ink (§5): pen/mouse input on the pages, and the strokes to draw. */
  ink?: InkController;
}

interface Detail {
  canvas: HTMLCanvasElement;
  key: string;
  /** What the overlay shows: the ideal page width and its clip (for painting ink on it). */
  width: number;
  clip: RenderClip;
}

/** The stroke in progress (§5.2 wet layer): one viewport-sized canvas over the pages. */
interface Wet {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  page: number;
  style: InkStyle;
  /** Where the canvas sits in content coordinates (CSS px). */
  left: number;
  top: number;
}

export interface PageLink {
  label: string;
  rect: readonly [number, number, number, number];
}

interface Slot {
  page: number;
  /** Clips to the (cropped) page; `sheet` inside holds the whole page, offset by the crop. */
  el: HTMLDivElement;
  sheet: HTMLDivElement;
  canvas: HTMLCanvasElement;
  /** Width of the bitmap currently drawn (0 = blank placeholder). */
  drawnWidth: number;
  /** High-zoom overlay with the visible part rendered sharp. */
  detail: Detail | null;
  /** Device-grid phase the slot's offset was snapped for (see gridPhase). */
  phase: string;
}

interface Anchor {
  /** Point in the viewport (CSS px from the container's top-left) that must stay still. */
  x: number;
  y: number;
}

/** A sideways finger move this long (CSS px) turns the page in page-turn mode. */
const SWIPE_PX = 60;

const POSITION_DEBOUNCE_MS = 300;
/** Full-quality pass after this much scroll/zoom idle (§4 two-stage rendering). */
const IDLE_MS = 120;
/** Above this speed (CSS px per ms, ~1.5 screens/s) render the cheap stage first. */
const FAST_PX_PER_MS = 1.5;
/** Above this (~3 portrait screens/s on the tablet), the cheaper fling preview (T2.2.3). */
const VERY_FAST_PX_PER_MS = 4;
/** How long the link hint shows after the pages stop moving (T2.2.10). */
const LINK_HINT_MS = 1400;
/** Detail render margin around the viewport, CSS px (small pans stay sharp). */
const DETAIL_MARGIN = 96;

/**
 * Virtualized continuous page list (PLAN.md §4). Imperative on purpose: scrolling and zooming
 * never touch React state (CLAUDE.md "No React state updates per frame"). Only visible pages ±1
 * have DOM nodes; the scheduler renders what each frame needs, in priority order, into its
 * budgeted cache, and slots draw the best bitmap available (a low-res one while moving fast).
 */
export class PageScroller implements InkMapper, WetInk, SelectMapper {
  private readonly container: HTMLElement;
  private readonly content: HTMLDivElement;
  private readonly slots = new Map<number, Slot>();
  private readonly scheduler: RenderScheduler;
  private readonly gap: number;
  private spread: SpreadMode;
  private paging: PagingMode = 'continuous';
  /** A one-finger press that may be a sideways swipe (page-turn mode). */
  private swipe: { id: number; x: number; y: number } | null = null;
  private readonly padding: number;
  private readonly opts: ScrollerOptions;
  private sizes: readonly PageSize[];
  private cropOf: (page: number) => Crop;
  private linksOf: (page: number) => readonly PageLink[];
  /** Page sizes as displayed: cropped when trimming. */
  private shown: PageSize[] = [];
  private mode: ZoomMode;
  private layout: PageLayout;
  private contentWidth = 0;
  private filter: string;
  private frame = 0;
  private positionTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private painted = false;
  private destroyed = false;
  private readonly resizeObserver: ResizeObserver;
  private readonly unsubscribeReady: () => void;
  private lastWidth = 0;
  private lastHeight = 0;
  /**
   * Viewport position of the scrolled content's origin, CSS px, scroll excluded. Slots snap to
   * the device grid relative to it (a toolbar of calc()'d height leaves it off-grid). Measured on
   * layout changes only: a per-frame getBoundingClientRect would force layout.
   */
  private origin = { x: 0, y: 0 };
  /**
   * The viewport as of the start of the current update. Every per-frame computation uses it:
   * reading scroll offsets or client sizes after a DOM write (slot creation, a canvas draw)
   * forces a synchronous layout, which cost ~95 ms per 3 s of fling (T2.2.3).
   */
  private view = { top: 0, left: 0, width: 0, height: 0 };
  // Scroll speed tracking for two-stage rendering.
  private lastScrollTop = 0;
  /**
   * The position last seen while attached. A view torn down by React is detached before its
   * effects clean up: it then reads scrollTop 0 and width 0 (fit-width relayouts to a tiny zoom),
   * so the final save must use this instead (found when one book replaced another).
   */
  private known: ViewPosition | null = null;
  private lastScrollTime = 0;
  private speed = 0;
  private direction: -1 | 0 | 1 = 0;
  private fast = false;
  private currentPage = -1;
  // Ctrl+wheel / pinch: zoom requests are coalesced to one relayout per frame.
  private pendingZoom: { factor: number; anchor: Anchor } | null = null;
  private zoomFrame = 0;
  private readonly touches = new Map<number, { x: number; y: number }>();
  private pinchDistance = 0;
  /**
   * A pinch in progress (T2.2.3): the content is only CSS-scaled while the fingers move, and
   * laid out and rendered once on release. Relayout + render per move cost 50–580 ms frames.
   */
  private pinch: {
    startZoom: number;
    startDistance: number;
    /** The pinch point in content coordinates (the CSS transform origin). */
    origin: { x: number; y: number };
    scale: number;
  } | null = null;
  private pinchFrame = 0;
  private readonly inkInput: InkInput | null = null;
  private wet: Wet | null = null;
  /** The pages just stopped: links hint that they're links (CSS, `data-settled`). */
  private hinting = false;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly unsubscribeInk: () => void = () => {};

  constructor(container: HTMLElement, options: ScrollerOptions) {
    this.container = container;
    this.opts = options;
    this.scheduler = options.scheduler;
    this.gap = options.gap ?? 12;
    this.spread = options.spread ?? 'none';
    if (options.paging) this.applyPaging(options.paging);
    this.padding = options.padding ?? 16;
    this.sizes = options.sizes;
    this.cropOf = options.crop ?? (() => NO_CROP);
    this.linksOf = options.links ?? (() => []);
    this.shown = this.shownSizes();
    this.filter = options.filter;
    this.mode = options.initialZoom ?? { kind: 'fit-width' };
    this.content = document.createElement('div');
    this.content.className = 'page-scroller__content';
    container.append(this.content);
    this.lastWidth = container.clientWidth;
    this.lastHeight = container.clientHeight;
    this.layout = this.computeLayout();
    this.applyContentSize();
    this.measureOrigin();
    if (options.initialPosition) {
      container.scrollTop = scrollTopFor(this.layout, options.initialPosition);
    }
    this.lastScrollTop = container.scrollTop;
    this.unsubscribeReady = this.scheduler.onReady((page) => {
      const slot = this.slots.get(page);
      if (slot) {
        this.refresh(slot);
        this.refreshDetail(slot);
      }
    });
    container.addEventListener('scroll', this.onScroll, { passive: true });
    // Not passive: Ctrl+wheel must be prevented, or the browser zooms the whole UI.
    container.addEventListener('wheel', this.onWheel, { passive: false });
    container.addEventListener('pointerdown', this.onPointerDown);
    container.addEventListener('pointermove', this.onPointerMove);
    container.addEventListener('pointerup', this.onPointerUp);
    container.addEventListener('pointercancel', this.onPointerUp);
    container.addEventListener('keydown', this.onKeyDown);
    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(container);
    const ink = options.ink;
    if (ink) {
      const select = options.select ? new PageSelect(container, this, options.select) : null;
      this.inkInput = new InkInput(container, this, ink, this, select);
      this.unsubscribeInk = ink.subscribe((page, change) => {
        if (page === ALL_PAGES) {
          for (const slot of this.slots.values()) this.inkChanged(slot, null);
          return;
        }
        const slot = this.slots.get(page);
        if (slot) this.inkChanged(slot, change);
      });
    }
    this.update();
    this.opts.onZoomChange?.(this.mode, this.layout.zoom);
  }

  /** The reader's place right now (zoom-independent page/offset, plus the current zoom). */
  position(): ViewPosition {
    if (this.container.isConnected || !this.known) this.remember();
    return this.known ?? positionAt(this.layout, this.container.scrollTop);
  }

  private remember(): void {
    if (this.container.isConnected) {
      this.known = positionAt(this.layout, this.container.scrollTop);
    }
  }

  zoom(): number {
    return this.layout.zoom;
  }

  zoomMode(): ZoomMode {
    return this.mode;
  }

  scrollToPosition(position: Pick<ViewPosition, 'page' | 'pageOffset'>): void {
    this.container.scrollTop = scrollTopFor(this.layout, position);
    this.remember();
    this.update();
  }

  /** Changes the zoom mode, keeping `anchor` (default: the viewport center) still. */
  setZoomMode(mode: ZoomMode, anchor?: Anchor): void {
    this.mode = mode.kind === 'custom' ? { kind: 'custom', zoom: clampZoom(mode.zoom) } : mode;
    this.relayout(anchor ?? this.center());
  }

  /** Multiplies the zoom (Ctrl+wheel, pinch, zoom buttons), keeping `anchor` still. */
  zoomBy(factor: number, anchor?: Anchor): void {
    this.setZoomMode({ kind: 'custom', zoom: this.layout.zoom * factor }, anchor);
  }

  /** Page sizes changed (background measuring finished): relayout, keeping the place. */
  setSizes(sizes: readonly PageSize[]): void {
    this.sizes = sizes;
    this.shown = this.shownSizes();
    this.relayout({ x: 0, y: 0 });
    for (const slot of this.slots.values()) this.buildLinks(slot);
  }

  /** The index changed: rebuild the hotspots of the pages on screen (cheap: few per page). */
  setLinks(links: (page: number) => readonly PageLink[]): void {
    this.linksOf = links;
    for (const slot of this.slots.values()) this.buildLinks(slot);
  }

  /**
   * Continuous scrolling, one page (or spread) at a time, or sideways page-turn (T1.7.2c). The
   * paged modes snap rows with CSS scroll snapping, so keys, flings and the wheel stay native
   * (compositor scrolling, §4) and stop at each page; page-turn adds sideways swipes and ←/→.
   */
  setPaging(mode: PagingMode): void {
    if (mode === this.paging) return;
    const place = this.position();
    this.applyPaging(mode);
    if (mode !== 'continuous') this.scrollToPosition({ page: place.page, pageOffset: 0 });
  }

  private applyPaging(mode: PagingMode): void {
    this.paging = mode;
    if (mode === 'continuous') delete this.container.dataset.paging;
    else this.container.dataset.paging = mode;
  }

  /** Next or previous page (or spread); false at either end of the book. */
  turn(dir: 1 | -1): boolean {
    const from = positionAt(this.layout, this.container.scrollTop + 1).page;
    const to = turnTarget(this.layout, from, dir);
    if (to === null) return false;
    this.scrollToPosition({ page: to, pageOffset: 0 });
    if (this.paging === 'horizontal') {
      // A short slide in from the side it came from (translate + opacity, --duration-enter: 0
      // in Fast mode and with reduce motion).
      const c = this.content;
      c.dataset.turn = dir === 1 ? 'next' : 'prev';
      // Cleared after the slide; also by a timer, in case animations are off (no animationend).
      setTimeout(() => delete c.dataset.turn, 400);
    }
    return true;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.paging === 'continuous' || e.altKey || e.ctrlKey || e.metaKey) return;
    // A page (or spread) per press: native PageDown plus snapping can land on the same page.
    const sideways = this.paging === 'horizontal';
    const dir =
      e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey) || (sideways && e.key === 'ArrowRight')
        ? 1
        : e.key === 'PageUp' || (e.key === ' ' && e.shiftKey) || (sideways && e.key === 'ArrowLeft')
          ? -1
          : 0;
    if (dir === 0) return;
    e.preventDefault();
    this.turn(dir);
  };

  /** One page per row, or two-page spreads (T1.7.2b): relayout, keeping the place. */
  setSpread(spread: SpreadMode): void {
    if (spread === this.spread) return;
    this.spread = spread;
    this.relayout({ x: 0, y: 0 });
  }

  /** Trim margins changed (measured, toggled): relayout, keeping the place. */
  setCrop(crop: (page: number) => Crop): void {
    this.cropOf = crop;
    this.shown = this.shownSizes();
    this.relayout({ x: 0, y: 0 });
  }

  /** Theme changed: redraw what's on screen from cached bitmaps (no re-render). */
  setFilter(filter: string): void {
    this.filter = filter;
    for (const slot of this.slots.values()) {
      slot.drawnWidth = 0; // force a redraw with the new filter
      this.refresh(slot);
      if (slot.detail) slot.detail.key = '';
      this.refreshDetail(slot);
    }
  }

  /** The page under the middle of the view (0-based). */
  centerPage(): number {
    return positionAt(this.layout, this.container.scrollTop + this.container.clientHeight / 2).page;
  }

  /** Where the whole (uncropped) page `page` is on screen, in client coordinates. */
  pageRect(page: number): { left: number; top: number; width: number; height: number } {
    const box = this.container.getBoundingClientRect();
    const sh = this.sheet(page);
    return {
      left: box.left + this.slotX(page) - sh.crop[0] * sh.w - this.container.scrollLeft,
      top: box.top + (this.layout.tops[page] ?? 0) - sh.crop[1] * sh.h - this.container.scrollTop,
      width: sh.w,
      height: sh.h,
    };
  }

  // ---- ink mapping (InkMapper, T1.5.3) ----

  pageAt(clientX: number, clientY: number): { page: number; x: number; y: number } | null {
    // The cached origin (layout changes re-measure it): no forced layout per pointer sample.
    const cx = clientX - this.origin.x + this.container.scrollLeft;
    const cy = clientY - this.origin.y + this.container.scrollTop;
    let page = positionAt(this.layout, cy).page;
    // A spread: right of the fold is the row's second page.
    const right = page + 1;
    if (
      right < this.layout.count &&
      this.layout.rowStart[right] === page &&
      cx >= this.slotX(right)
    )
      page = right;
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
    const [w, h] = this.sizes[page] ?? [0, 0];
    const crop = this.cropOf(page);
    return {
      x: (cx - this.slotX(page)) / z + crop[0] * w,
      y: (cy - (this.layout.tops[page] ?? 0)) / z + crop[1] * h,
    };
  }

  /** A page point in client coordinates (the inverse of `toPage`). */
  fromPage(page: number, x: number, y: number): { x: number; y: number } {
    const z = this.layout.zoom || 1;
    const [w, h] = this.sizes[page] ?? [0, 0];
    const crop = this.cropOf(page);
    return {
      x: (x - crop[0] * w) * z + this.slotX(page) + this.origin.x - this.container.scrollLeft,
      y:
        (y - crop[1] * h) * z +
        (this.layout.tops[page] ?? 0) +
        this.origin.y -
        this.container.scrollTop,
    };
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
    cancelAnimationFrame(this.zoomFrame);
    cancelAnimationFrame(this.pinchFrame);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.container.removeEventListener('scroll', this.onScroll);
    this.container.removeEventListener('wheel', this.onWheel);
    this.container.removeEventListener('pointerdown', this.onPointerDown);
    this.container.removeEventListener('pointermove', this.onPointerMove);
    this.container.removeEventListener('pointerup', this.onPointerUp);
    this.container.removeEventListener('pointercancel', this.onPointerUp);
    this.container.removeEventListener('keydown', this.onKeyDown);
    this.resizeObserver.disconnect();
    this.unsubscribeReady();
    this.inkInput?.destroy();
    this.unsubscribeInk();
    if (this.wet) {
      this.wet.canvas.width = this.wet.canvas.height = 0;
      this.wet = null;
    }
    for (const page of [...this.slots.keys()]) this.removeSlot(page);
    this.content.remove();
    // Another pane may live on: release this one's renders and canvas pixels.
    this.scheduler.setWanted([], this.opts.owner);
    this.scheduler.setExternalPixels(0, this.opts.owner);
  }

  // ---- layout ----

  private center(): Anchor {
    return { x: this.container.clientWidth / 2, y: this.container.clientHeight / 2 };
  }

  private shownSizes(): PageSize[] {
    return this.sizes.map((s, i) => croppedSize(s, this.cropOf(i)));
  }

  /** The whole (uncropped) page in CSS px at the current zoom, and its crop. */
  private sheet(page: number): { w: number; h: number; crop: Crop } {
    const crop = this.cropOf(page);
    const [w, h] = this.sizes[page] ?? [0, 0];
    return { w: w * this.layout.zoom, h: h * this.layout.zoom, crop };
  }

  private computeLayout(): PageLayout {
    const width = Math.max(1, this.container.clientWidth - 2 * this.padding);
    const height = Math.max(1, this.container.clientHeight - 2 * this.padding);
    const across = this.spread === 'none' ? 1 : 2;
    const byWidth = fitWidthZoom(this.shown, width, { across, gap: this.gap });
    const firstH = this.shown[0]?.[1] ?? 0;
    const zoom =
      this.mode.kind === 'fit-width'
        ? byWidth
        : this.mode.kind === 'fit-page'
          ? across === 1
            ? fitPageZoom(this.shown, width, height)
            : firstH > 0
              ? Math.min(byWidth, height / firstH)
              : byWidth
          : this.mode.zoom;
    return computeLayout(this.shown, {
      zoom: clampZoom(zoom),
      gap: this.gap,
      padding: this.padding,
      spread: this.spread,
    });
  }

  private applyContentSize(): void {
    this.contentWidth = Math.max(
      this.container.clientWidth,
      this.layout.maxWidth + 2 * this.padding,
    );
    this.content.style.height = `${this.layout.totalHeight}px`;
    this.content.style.width = `${this.contentWidth}px`;
  }

  /** New layout (zoom or size change), keeping the content under `anchor` still. */
  private relayout(anchor: Anchor): void {
    const prev = this.layout;
    const prevContentWidth = this.contentWidth;
    const prevTop = this.container.scrollTop;
    const prevLeft = this.container.scrollLeft;
    this.layout = this.computeLayout();
    this.applyContentSize();
    this.container.scrollTop = scrollTopForZoom(prev, this.layout, prevTop, anchor.y);
    this.remember();
    this.container.scrollLeft = scrollLeftForZoom(
      prevLeft,
      prevContentWidth,
      this.contentWidth,
      anchor.x,
      this.container.clientWidth,
    );
    this.lastScrollTop = this.container.scrollTop;
    this.measureOrigin();
    const grid = this.gridOrigin();
    for (const slot of this.slots.values()) this.placeSlot(slot, grid);
    if (prev.zoom !== this.layout.zoom) {
      // Moving (zoom gesture): show stretched bitmaps now, render sharp ones when it settles.
      this.fast = true;
      this.armIdle();
      this.opts.onZoomChange?.(this.mode, this.layout.zoom);
    }
    this.update();
  }

  private onResize(): void {
    if (this.destroyed) return;
    // The observer also fires once on attach: the container may have moved since construction.
    if (this.measureOrigin()) {
      const grid = this.gridOrigin();
      for (const slot of this.slots.values()) this.placeSlot(slot, grid);
    }
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === this.lastWidth && h === this.lastHeight) return;
    // Detached or hidden (0 × 0): nothing to lay out, and a fit-width zoom of 0 would lose the place.
    if (w === 0 || h === 0) return;
    this.lastWidth = w;
    this.lastHeight = h;
    this.relayout({ x: 0, y: 0 });
  }

  // ---- input ----

  private readonly onScroll = (): void => {
    const now = performance.now();
    const top = this.container.scrollTop;
    const dt = Math.max(1, now - this.lastScrollTime);
    const dy = top - this.lastScrollTop;
    // Exponential smoothing: one big jump (Page Down) shouldn't count as a fast fling.
    this.speed = this.speed * 0.6 + (Math.abs(dy) / dt) * 0.4;
    if (dy !== 0) this.direction = dy > 0 ? 1 : -1;
    this.lastScrollTop = top;
    this.remember();
    this.lastScrollTime = now;
    if (this.hinting) this.hideHint(); // only once per scroll: a flag check, no DOM write per event
    if (this.speed > FAST_PX_PER_MS) this.fast = true;
    // One update per frame, however many scroll events arrive.
    if (!this.frame) this.frame = requestAnimationFrame(() => this.update());
    this.armIdle();
    if (this.positionTimer) clearTimeout(this.positionTimer);
    this.positionTimer = setTimeout(() => this.flushPosition(), POSITION_DEBOUNCE_MS);
  };

  private readonly onWheel = (e: WheelEvent): void => {
    // Ctrl+wheel and trackpad pinch (Chrome reports pinch as Ctrl+wheel) zoom the pages.
    if (!e.ctrlKey) return;
    e.preventDefault();
    const rect = this.container.getBoundingClientRect();
    this.queueZoom(wheelZoomFactor(e.deltaY, e.deltaMode), {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return;
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.swipe = this.touches.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    if (this.touches.size === 2) {
      this.pinchDistance = this.touchDistance();
      this.startPinch();
    }
  };

  private startPinch(): void {
    const [a, b] = [...this.touches.values()];
    if (!a || !b || this.pinchDistance <= 0) return;
    const rect = this.container.getBoundingClientRect();
    const anchor = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
    // Scale about the point between the fingers, in content coordinates.
    const origin = {
      x: anchor.x + this.container.scrollLeft,
      y: anchor.y + this.container.scrollTop,
    };
    this.pinch = {
      startZoom: this.layout.zoom,
      startDistance: this.pinchDistance,
      origin,
      scale: 1,
    };
    this.content.style.transformOrigin = `${origin.x}px ${origin.y}px`;
  }

  /** Release: one relayout at the final zoom, keeping the pinch point still. */
  private endPinch(): void {
    const p = this.pinch;
    this.pinch = null;
    cancelAnimationFrame(this.pinchFrame);
    this.pinchFrame = 0;
    this.content.style.transform = '';
    this.content.style.transformOrigin = '';
    if (!p || Math.abs(p.scale - 1) <= 0.005) return;
    // Where the pinch point is now: two fingers may also have panned the view natively.
    this.zoomBy(p.scale, {
      x: p.origin.x - this.container.scrollLeft,
      y: p.origin.y - this.container.scrollTop,
    });
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (!this.touches.has(e.pointerId)) return;
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = this.pinch;
    if (this.touches.size !== 2 || !p) return;
    const d = this.touchDistance();
    // Within the zoom limits, as the relayout on release will be.
    p.scale = clampZoom((p.startZoom * d) / p.startDistance) / p.startZoom;
    if (this.pinchFrame) return;
    this.pinchFrame = requestAnimationFrame(() => {
      this.pinchFrame = 0;
      // transform only (compositor): no layout, no render while the fingers move.
      if (this.pinch) this.content.style.transform = `scale(${this.pinch.scale})`;
    });
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    const sw = this.swipe;
    if (sw && sw.id === e.pointerId) {
      this.swipe = null;
      const dx = e.clientX - sw.x;
      const dy = e.clientY - sw.y;
      // A sideways swipe turns the page, unless the page is zoomed wider than the screen
      // (then the finger pans it).
      const wide = this.container.scrollWidth > this.container.clientWidth + 1;
      if (
        this.paging === 'horizontal' &&
        e.type === 'pointerup' &&
        !wide &&
        Math.abs(dx) > SWIPE_PX &&
        Math.abs(dx) > 1.5 * Math.abs(dy)
      )
        this.turn(dx < 0 ? 1 : -1);
    }
    if (this.touches.size < 2) {
      this.pinchDistance = 0;
      if (this.pinch) this.endPinch();
    }
  };

  private touchDistance(): number {
    const [a, b] = [...this.touches.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  /** Coalesces zoom input to one relayout per frame (wheel events can arrive faster). */
  private queueZoom(factor: number, anchor: Anchor): void {
    const prev = this.pendingZoom?.factor ?? 1;
    this.pendingZoom = { factor: prev * factor, anchor };
    if (this.zoomFrame) return;
    this.zoomFrame = requestAnimationFrame(() => {
      this.zoomFrame = 0;
      const z = this.pendingZoom;
      this.pendingZoom = null;
      if (z && !this.destroyed) this.zoomBy(z.factor, z.anchor);
    });
  }

  private armIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(this.onIdle, IDLE_MS);
  }

  /** Scrolling/zooming settled: second stage, full quality for what's on screen. */
  private readonly onIdle = (): void => {
    this.idleTimer = null;
    this.speed = 0;
    this.fast = false;
    this.update();
    this.showHint();
  };

  /**
   * The pages came to rest: for a moment, references show they're links (`equations.linkHint`;
   * the CSS decides whether and how). Never while moving, so it doesn't pull the eye mid-scroll.
   */
  private showHint(): void {
    if (this.hintTimer) clearTimeout(this.hintTimer);
    if (!this.hinting) this.container.dataset.settled = '';
    this.hinting = true;
    this.hintTimer = setTimeout(() => this.hideHint(), LINK_HINT_MS);
  }

  private hideHint(): void {
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = null;
    this.hinting = false;
    delete this.container.dataset.settled;
  }

  private flushPosition(): void {
    if (this.positionTimer) clearTimeout(this.positionTimer);
    this.positionTimer = null;
    if (!this.destroyed) this.opts.onPosition?.(this.position());
  }

  // ---- per-frame update ----

  private dpr(): number {
    return window.devicePixelRatio || 1;
  }

  /** Aspect of the whole page (renders always cover the whole page; the slot crops it). */
  private aspect(page: number): number {
    const [w, h] = this.sizes[page] ?? [1, 1];
    return h / (w || 1);
  }

  private fullWidth = (page: number): number =>
    renderWidth(this.sheet(page).w, this.aspect(page), this.dpr(), 'full', this.opts.maxPagePixels);

  private lowWidth = (page: number): number =>
    renderWidth(
      this.sheet(page).w,
      this.aspect(page),
      this.dpr(),
      this.speed > VERY_FAST_PX_PER_MS ? 'preview' : 'low',
      this.opts.maxPagePixels,
    );

  /** Uncapped device width at full sharpness (what the 16 MP cap may cut down). */
  private idealWidth(page: number): number {
    const css = this.sheet(page).w;
    return Math.round(css * Math.min(MAX_DPR, Math.max(1, this.dpr())));
  }

  /** A page's left edge: its row centered in the content (a spread's fold on the center line). */
  private slotX(page: number): number {
    const w = this.layout.widths[page] ?? 0;
    const x = this.layout.xs[page] ?? -w / 2;
    return Math.max(this.padding, this.contentWidth / 2 + x);
  }

  /**
   * High-zoom detail for a visible page: when its full render is capped below the ideal
   * resolution, the visible part (plus a margin) is rendered at the ideal one (§4 "tiles").
   */
  private detailFor(page: number): { width: number; clip: RenderClip; scale: number } | null {
    const ideal = this.idealWidth(page);
    if (ideal <= this.fullWidth(page) * 1.05) return null;
    // Rects are in whole-page (sheet) coordinates; the crop only shifts where the sheet sits.
    const sh = this.sheet(page);
    const css = sh.w;
    const rect = visiblePageRect(
      {
        x: this.slotX(page) - sh.crop[0] * sh.w,
        y: (this.layout.tops[page] ?? 0) - sh.crop[1] * sh.h,
        width: sh.w,
        height: sh.h,
      },
      {
        x: this.view.left,
        y: this.view.top,
        width: this.view.width,
        height: this.view.height,
      },
      DETAIL_MARGIN,
    );
    if (!rect) return null;
    // Device px per CSS px at the ideal width. Within the DPR cap that is the DPR itself, so the
    // overlay lands 1:1 on device pixels like the full page canvas (sizeCanvas).
    const ratio = Math.min(MAX_DPR, Math.max(1, this.dpr()));
    const scale = ratio === this.dpr() ? ratio : ideal / css;
    const clip = snapClip(
      {
        x: Math.floor(rect.x * scale),
        y: Math.floor(rect.y * scale),
        width: Math.ceil(rect.width * scale),
        height: Math.ceil(rect.height * scale),
      },
      ideal,
      Math.round(ideal * this.aspect(page)),
    );
    return { width: ideal, clip, scale };
  }

  private update(): void {
    this.frame = 0;
    if (this.destroyed) return;
    // All viewport reads happen here, before any DOM write below (see `view`).
    const c = this.container;
    this.view = {
      top: c.scrollTop,
      left: c.scrollLeft,
      width: c.clientWidth,
      height: c.clientHeight,
    };
    const visible = visibleRange(this.layout, this.view.top, this.view.height);
    const grid = { x: this.origin.x - this.view.left, y: this.origin.y - this.view.top };
    // Visible ±1 (§4), grown to whole rows so a spread never shows half of itself.
    const keep = wholeRows(this.layout, expandRange(visible, 1, this.layout.count));
    for (const page of [...this.slots.keys()]) {
      if (page < keep.first || page > keep.last) this.removeSlot(page);
    }
    for (let p = keep.first; p <= keep.last; p++) {
      if (!this.slots.has(p)) this.createSlot(p, grid);
    }
    // Re-snap once the motion settles: mid-fling, half-pixel offsets aren't visible.
    if (!this.fast) {
      const phase = this.gridPhase(grid);
      for (const slot of this.slots.values())
        if (slot.phase !== phase) this.positionSlot(slot, grid);
    }
    const wanted: WantedRender[] = planRenders({
      first: visible.first,
      last: visible.last,
      count: this.layout.count,
      direction: this.direction,
      fast: this.fast,
      fullWidth: this.fullWidth,
      lowWidth: this.lowWidth,
      bookmarked: this.opts.bookmarkedPages?.() ?? [],
    });
    if (!this.fast) {
      // Detail renders go right after the visible pages' full renders.
      const details: WantedRender[] = [];
      for (let p = visible.first; p <= visible.last; p++) {
        const d = this.detailFor(p);
        if (d) details.push({ page: p, width: d.width, clip: d.clip, priority: PRIORITY.visible });
      }
      const afterVisible = wanted.findIndex((w) => w.priority !== PRIORITY.visible);
      wanted.splice(afterVisible < 0 ? wanted.length : afterVisible, 0, ...details);
    }
    this.scheduler.setWanted(wanted, this.opts.owner);
    for (const slot of this.slots.values()) {
      this.refresh(slot);
      this.refreshDetail(slot);
    }
    this.reportCanvasPixels();
    // The page counted as "current": the one under a point a little below the top edge.
    const page = positionAt(this.layout, this.view.top + this.view.height * 0.25).page;
    if (page !== this.currentPage) {
      this.currentPage = page;
      this.opts.onPageChange?.(page);
    }
  }

  // ---- slots ----

  private createSlot(page: number, grid: { x: number; y: number }): Slot {
    const el = document.createElement('div');
    el.className = 'page-scroller__page';
    el.dataset.page = String(page);
    const sheet = document.createElement('div');
    sheet.className = 'page-scroller__sheet';
    const canvas = document.createElement('canvas');
    canvas.dataset.page = String(page);
    sheet.append(canvas);
    el.append(sheet);
    const slot: Slot = { page, el, sheet, canvas, drawnWidth: 0, detail: null, phase: '' };
    this.buildLinks(slot);
    this.opts.ink?.show(page);
    this.inkChanged(slot, undefined);
    this.placeSlot(slot, grid);
    this.content.append(el);
    this.slots.set(page, slot);
    return slot;
  }

  private placeSlot(slot: Slot, grid: { x: number; y: number }): void {
    const w = this.layout.widths[slot.page] ?? 0;
    const h = this.layout.heights[slot.page] ?? 0;
    this.positionSlot(slot, grid);
    const dpr = this.dpr();
    slot.el.style.width = `${w}px`;
    slot.el.style.height = `${h}px`;
    const sh = this.sheet(slot.page);
    slot.sheet.style.width = `${sh.w}px`;
    slot.sheet.style.height = `${sh.h}px`;
    slot.sheet.style.transform = `translate(${snapToDevice(-sh.crop[0] * sh.w, dpr)}px, ${snapToDevice(-sh.crop[1] * sh.h, dpr)}px)`;
    this.sizeCanvas(slot);
    // A detail overlay belongs to one zoom; it's re-requested for the new layout.
    if (slot.detail) slot.detail.key = '';
  }

  /**
   * Where the scrolled content sits against the device-pixel grid: its viewport origin minus
   * the scroll, in CSS px. Chrome keeps scrollTop in whole CSS px, so at DPR 1.5 every odd
   * scroll offset is half a device pixel; slots compensate (positionSlot).
   */
  private gridOrigin(): { x: number; y: number } {
    return {
      x: this.origin.x - this.container.scrollLeft,
      y: this.origin.y - this.container.scrollTop,
    };
  }

  /** Key of the grid phase: slots need re-snapping only when it changes. */
  private gridPhase(o: { x: number; y: number }): string {
    const d = this.dpr();
    const frac = (v: number) => (((v * d) % 1) + 1) % 1;
    return `${d}:${frac(o.x).toFixed(3)},${frac(o.y).toFixed(3)}`;
  }

  /**
   * transform, not top/left: moving a slot never triggers layout of its siblings. The offset
   * snaps so the page lands on whole device pixels: a canvas at a half-pixel offset is
   * resampled and its text blurs.
   */
  private positionSlot(slot: Slot, o: { x: number; y: number }): void {
    const dpr = this.dpr();
    const x = snapToDevice(this.slotX(slot.page), dpr, o.x);
    const y = snapToDevice(this.layout.tops[slot.page] ?? 0, dpr, o.y);
    slot.el.style.transform = `translate(${x}px, ${y}px)`;
    slot.phase = this.gridPhase(o);
  }

  /** Updates `origin`; true when it moved. */
  private measureOrigin(): boolean {
    const r = this.container.getBoundingClientRect();
    const x = r.left + this.container.clientLeft;
    const y = r.top + this.container.clientTop;
    if (x === this.origin.x && y === this.origin.y) return false;
    this.origin = { x, y };
    return true;
  }

  /**
   * A full-quality bitmap is exactly the sheet's device width: size the canvas so it maps 1:1 to
   * device pixels (the sheet's CSS width rarely does). Anything else (low-res, capped, a bitmap
   * from before a zoom) is stretched to fill the sheet.
   */
  private sizeCanvas(slot: Slot): void {
    const { canvas } = slot;
    const exact =
      slot.drawnWidth > 0 && slot.drawnWidth === this.idealWidth(slot.page)
        ? pixelExactCss(canvas.width, canvas.height, this.dpr())
        : null;
    const w = exact ? `${exact.width}px` : '';
    const h = exact ? `${exact.height}px` : '';
    if (canvas.style.width !== w) canvas.style.width = w;
    if (canvas.style.height !== h) canvas.style.height = h;
  }

  /**
   * Hotspot anchors for a slot's references, positioned in percent of the page so zooming never
   * rebuilds them. Real links: focusable, Enter activates (keyboard access).
   */
  private buildLinks(slot: Slot): void {
    const links = this.linksOf(slot.page);
    // Index snapshots arrive every few pages: keep the anchors (and a hover on them) when the
    // links didn't change.
    const [w, h] = this.sizes[slot.page] ?? [1, 1];
    // Positions are fractions of the page size: rebuilt when the measured size replaces the
    // estimate (T2.2.9; pages of a scan rarely all share the first page's size).
    const key = `${w}x${h}:` + links.map((l) => `${l.label}@${l.rect.join(',')}`).join('|');
    if (slot.el.dataset.links === key) return;
    slot.el.dataset.links = key;
    slot.sheet.querySelector('.page-scroller__links')?.remove();
    if (links.length === 0) return;
    const layer = document.createElement('div');
    layer.className = 'page-scroller__links';
    for (const link of links) {
      const a = document.createElement('a');
      a.className = 'eq-link';
      a.href = `#eq-${link.label}`;
      a.dataset.label = link.label;
      a.setAttribute('aria-label', `Equation ${link.label}`);
      const [x0, y0, x1, y1] = link.rect;
      a.style.left = `${(x0 / w) * 100}%`;
      a.style.top = `${(y0 / h) * 100}%`;
      a.style.width = `${((x1 - x0) / w) * 100}%`;
      a.style.height = `${((y1 - y0) / h) * 100}%`;
      // Hover previews for a mouse or a hovering pen (S Pen), never for a finger: a tap fires
      // compatibility hover events, and the tap itself opens the equation (T2.2.1).
      a.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'touch') return;
        this.opts.onLinkHover?.(link.label, slot.page, a.getBoundingClientRect());
      });
      a.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'touch') return;
        this.opts.onLinkHover?.(link.label, slot.page, null);
      });
      a.addEventListener('click', (e) => {
        e.preventDefault();
        this.opts.onLink?.(link.label, slot.page);
      });
      layer.append(a);
    }
    slot.sheet.append(layer);
  }

  /**
   * The page's ink changed: `undefined` for a new slot (its first draw bakes the ink in), an
   * edit that only adds on top is painted on top, anything else repaints the page with its ink.
   */
  private inkChanged(slot: Slot, change: InkChange | null | undefined): void {
    const ink = this.opts.ink;
    const n = ink?.strokes(slot.page).length ?? 0;
    // Stroke count for tests and debugging; empty pages carry no attribute.
    if (n > 0) slot.el.dataset.inkStrokes = String(n);
    else delete slot.el.dataset.inkStrokes;
    if (change === undefined || !ink) return;
    if (change && !change.redraw) {
      const added = change.added;
      if (slot.drawnWidth > 0) {
        const ctx = slot.canvas.getContext('2d', { alpha: false });
        if (ctx) this.paintPageInk(ctx, slot.page, slot.canvas.width, null, added);
      }
      const d = slot.detail;
      if (d?.key) {
        const ctx = d.canvas.getContext('2d', { alpha: false });
        if (ctx) this.paintPageInk(ctx, slot.page, d.width, d.clip, added);
      }
      return;
    }
    slot.drawnWidth = 0; // repaint: page image, then all its ink
    this.refresh(slot);
    if (slot.detail) slot.detail.key = '';
    this.refreshDetail(slot);
  }

  /**
   * Bakes ink into a page canvas (§5.2 "rendered with the page"): scrolling past an inked page
   * then costs one bitmap draw, like a plain page. `width` is the whole page's width in canvas
   * pixels; `clip` the part a detail overlay shows.
   */
  private paintPageInk(
    ctx: CanvasRenderingContext2D,
    page: number,
    width: number,
    clip: RenderClip | null,
    added: readonly Stroke[] | null = null,
  ): void {
    const ink = this.opts.ink;
    if (!ink) return;
    const strokes = added ?? ink.strokes(page);
    if (strokes.length === 0) return;
    const pageW = this.sizes[page]?.[0] ?? 0;
    if (!(pageW > 0)) return;
    const t: InkTransform = { scale: width / pageW, dx: -(clip?.x ?? 0), dy: -(clip?.y ?? 0) };
    paintInk(ctx, strokes, ink.palette(), ink.pressureCurve(), t, added ? 'as-given' : 'layered');
  }

  // ---- wet layer (WetInk, T1.5.4) ----

  beginWet(page: number, style: InkStyle): void {
    const c = this.container;
    const dpr = this.dpr();
    let wet = this.wet;
    if (!wet) {
      const canvas = document.createElement('canvas');
      canvas.className = 'page-scroller__wet';
      // Low-latency path where the GPU supports it; correctness never depends on it.
      const ctx = canvas.getContext('2d', { desynchronized: true });
      if (!ctx) return;
      this.content.append(canvas);
      wet = { canvas, ctx, page, style, left: 0, top: 0 };
      this.wet = wet;
    }
    wet.page = page;
    wet.style = style;
    // Over the viewport, in content coordinates: pens don't scroll while writing.
    wet.left = c.scrollLeft;
    wet.top = c.scrollTop;
    const w = Math.max(1, Math.round(c.clientWidth * dpr));
    const h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (wet.canvas.width !== w || wet.canvas.height !== h) {
      wet.canvas.width = w;
      wet.canvas.height = h;
      this.reportCanvasPixels();
    }
    const cs = wet.canvas.style;
    cs.width = `${c.clientWidth}px`;
    cs.height = `${c.clientHeight}px`;
    cs.transform = `translate(${wet.left}px, ${wet.top}px)`;
    cs.mixBlendMode =
      style.tool === 'highlighter' ? (this.opts.ink?.palette().blend ?? 'normal') : 'normal';
    cs.display = 'block';
  }

  updateWet(points: Float32Array, length: number, predicted: Float32Array): void {
    const wet = this.wet;
    const ink = this.opts.ink;
    if (!wet || !ink) return;
    let all = points;
    let n = length;
    if (predicted.length > 0) {
      all = new Float32Array(length + predicted.length);
      all.set(points.subarray(0, length));
      all.set(predicted, length);
      n = all.length;
    }
    const outline = strokeOutline(
      wet.style.tool,
      wet.style.width,
      all,
      { pressureCurve: ink.pressureCurve(), last: false },
      n,
    );
    const { ctx, canvas, page } = wet;
    // Drawn now, in the input handler: no extra frame of waiting for rAF (§10.2 pen latency).
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const dpr = this.dpr();
    const z = this.layout.zoom;
    const [pw, ph] = this.sizes[page] ?? [0, 0];
    const crop = this.cropOf(page);
    const left = this.slotX(page) - crop[0] * pw * z;
    const top = (this.layout.tops[page] ?? 0) - crop[1] * ph * z;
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

  private draw(
    canvas: HTMLCanvasElement,
    bitmap: ImageBitmap,
    page: number,
    detail: { width: number; clip: RenderClip } | null = null,
  ): boolean {
    if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
    }
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return false;
    // The GPU applies the theme while blitting; no CPU pixel work (§10.1).
    ctx.filter = this.filter;
    ctx.drawImage(bitmap, 0, 0);
    ctx.filter = 'none';
    this.paintPageInk(ctx, page, detail?.width ?? canvas.width, detail?.clip ?? null);
    return true;
  }

  /** Draws the best cached page bitmap for a slot if it's better than what's shown. */
  private refresh(slot: Slot): void {
    const best = this.scheduler.best(slot.page, this.fullWidth(slot.page));
    if (!best || best.width === slot.drawnWidth) return;
    if (!this.draw(slot.canvas, best.bitmap, slot.page)) return;
    slot.drawnWidth = best.width;
    this.sizeCanvas(slot);
    this.reportCanvasPixels();
    this.opts.onPageDrawn?.(slot.page, best.width >= this.fullWidth(slot.page));
    if (!this.painted) {
      this.painted = true;
      this.opts.onFirstPaint?.();
    }
  }

  /** Shows (or hides) the high-zoom detail overlay of a slot. */
  private refreshDetail(slot: Slot): void {
    const d = this.fast ? null : this.detailFor(slot.page);
    if (!d) {
      // While moving, a stale overlay would sit at the wrong place: drop it; it comes back
      // sharp once the motion settles.
      this.removeDetail(slot);
      return;
    }
    const key = `${d.width}#${d.clip.x},${d.clip.y},${d.clip.width},${d.clip.height}`;
    if (slot.detail?.key === key) return;
    const bitmap = this.scheduler.detail(slot.page, d.width, d.clip);
    if (!bitmap) return; // not rendered yet; the stretched page shows meanwhile
    if (!slot.detail) {
      const canvas = document.createElement('canvas');
      canvas.className = 'page-scroller__detail';
      slot.sheet.append(canvas);
      slot.detail = { canvas, key: '', width: d.width, clip: d.clip };
    }
    const { canvas } = slot.detail;
    slot.detail.width = d.width;
    slot.detail.clip = d.clip;
    if (!this.draw(canvas, bitmap, slot.page, d)) return;
    canvas.style.left = `${d.clip.x / d.scale}px`;
    canvas.style.top = `${d.clip.y / d.scale}px`;
    canvas.style.width = `${d.clip.width / d.scale}px`;
    canvas.style.height = `${d.clip.height / d.scale}px`;
    slot.detail.key = key;
    this.reportCanvasPixels();
  }

  private removeDetail(slot: Slot): void {
    if (!slot.detail) return;
    slot.detail.canvas.width = slot.detail.canvas.height = 0;
    slot.detail.canvas.remove();
    slot.detail = null;
    this.reportCanvasPixels();
  }

  /** On-screen canvases share the render cache's budget (CLAUDE.md "Budget memory"). */
  private reportCanvasPixels(): void {
    let px = 0;
    for (const s of this.slots.values()) {
      px += s.canvas.width * s.canvas.height;
      if (s.detail) px += s.detail.canvas.width * s.detail.canvas.height;
    }
    if (this.wet) px += this.wet.canvas.width * this.wet.canvas.height;
    this.scheduler.setExternalPixels(px, this.opts.owner);
  }

  private removeSlot(page: number): void {
    const slot = this.slots.get(page);
    if (!slot) return;
    this.removeDetail(slot);
    // Free the canvas backing store now rather than at GC (memory budget, §4).
    slot.canvas.width = slot.canvas.height = 0;
    slot.el.remove();
    this.slots.delete(page);
    this.opts.ink?.hide(page);
  }
}
