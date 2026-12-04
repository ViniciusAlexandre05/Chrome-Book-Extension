/**
 * Continuous vertical page layout (PLAN.md §4): where each page sits, which pages are visible,
 * and how to keep the reader's place across zoom changes. Pure math, in CSS px; page sizes come
 * in PDF points, `zoom` is CSS px per point.
 *
 * Two-page spreads (T1.7.2a) put pages side by side in rows: `spread` pairs 1–2, 3–4…;
 * `spread-cover` shows the cover alone, then 2–3, 4–5…, as a printed book opens. A page's `xs`
 * is its left edge from the row's center line, so a row stays centered at any viewport width.
 */
import type { PageSize, ViewPosition } from '../model/records.ts';

/** Element i of a typed array, 0 when out of range (noUncheckedIndexedAccess). */
const at = (a: Float64Array, i: number): number => a[i] ?? 0;

export type SpreadMode = 'none' | 'spread' | 'spread-cover';

export interface LayoutOptions {
  /** CSS px per PDF point. */
  zoom: number;
  /** Pages side by side (default 'none': one page per row). */
  spread?: SpreadMode;
  /** Space between pages, CSS px. */
  gap: number;
  /** Space above the first and below the last page, CSS px. */
  padding: number;
}

export interface PageLayout {
  readonly zoom: number;
  readonly count: number;
  /** Top edge of page i, CSS px from the top of the content. */
  readonly tops: Float64Array;
  readonly heights: Float64Array;
  readonly widths: Float64Array;
  /** Left edge of page i from its row's center line, CSS px (negative: left of center). */
  readonly xs: Float64Array;
  /** First page of page i's row (i itself without spreads). */
  readonly rowStart: Int32Array;
  /** Height of page i's row (its tallest page), CSS px. */
  readonly rowHeights: Float64Array;
  readonly totalHeight: number;
  /** Widest row, CSS px (the content width before horizontal padding). */
  readonly maxWidth: number;
}

/** Pages per row from page `i` on: 2 in a spread, but the cover alone with `spread-cover`. */
export function rowLength(i: number, count: number, spread: SpreadMode = 'none'): number {
  if (spread === 'none' || (spread === 'spread-cover' && i === 0)) return 1;
  return Math.min(2, count - i);
}

export function computeLayout(sizes: readonly PageSize[], opts: LayoutOptions): PageLayout {
  if (!(opts.zoom > 0)) throw new RangeError(`zoom must be > 0, got ${opts.zoom}`);
  const n = sizes.length;
  const tops = new Float64Array(n);
  const heights = new Float64Array(n);
  const widths = new Float64Array(n);
  const xs = new Float64Array(n);
  const rowStart = new Int32Array(n);
  const rowHeights = new Float64Array(n);
  let y = opts.padding;
  let maxWidth = 0;
  for (let i = 0; i < n;) {
    const len = rowLength(i, n, opts.spread);
    let rowH = 0;
    let rowW = 0;
    for (let k = i; k < i + len; k++) {
      const [w, h] = sizes[k] ?? [0, 0];
      heights[k] = h * opts.zoom;
      widths[k] = w * opts.zoom;
      rowH = Math.max(rowH, at(heights, k));
      rowW += at(widths, k);
    }
    if (len === 2) {
      // The fold is the center line: left page ends a half gap before it, right starts after.
      xs[i] = -at(widths, i) - opts.gap / 2;
      xs[i + 1] = opts.gap / 2;
      rowW += opts.gap;
    } else xs[i] = -at(widths, i) / 2;
    for (let k = i; k < i + len; k++) {
      tops[k] = y;
      rowStart[k] = i;
      rowHeights[k] = rowH;
    }
    maxWidth = Math.max(
      maxWidth,
      len === 2 ? 2 * Math.max(-at(xs, i), at(widths, i + 1) + opts.gap / 2) : rowW,
    );
    i += len;
    y += rowH + (i < n ? opts.gap : 0);
  }
  return {
    zoom: opts.zoom,
    count: n,
    tops,
    heights,
    widths,
    xs,
    rowStart,
    rowHeights,
    totalHeight: y + opts.padding,
    maxWidth,
  };
}

/** Last page whose top is at or above `y` (binary search; 0 for y above the first page). */
export function pageAt(layout: PageLayout, y: number): number {
  let lo = 0;
  let hi = layout.count - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (at(layout.tops, mid) <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The first page of page i's row. */
export function rowOf(layout: PageLayout, page: number): number {
  return layout.rowStart[page] ?? page;
}

function rowSize(layout: PageLayout, first: number): number {
  return first + 1 < layout.count && layout.rowStart[first + 1] === first ? 2 : 1;
}

export interface PageRange {
  first: number;
  last: number;
}

/**
 * Pages intersecting the viewport `[scrollTop, scrollTop + viewportHeight)`, inclusive. A page
 * hidden in a gap counts as not visible. Empty layouts give `{first: 0, last: -1}`.
 */
export function visibleRange(
  layout: PageLayout,
  scrollTop: number,
  viewportHeight: number,
): PageRange {
  if (layout.count === 0) return { first: 0, last: -1 };
  const top = scrollTop;
  const bottom = scrollTop + Math.max(0, viewportHeight);
  let first = rowOf(layout, pageAt(layout, top));
  // `first`'s row may end above `top` (we're in the gap after it): then the next row is first.
  if (at(layout.tops, first) + at(layout.rowHeights, first) <= top) {
    const next = first + rowSize(layout, first);
    if (next < layout.count) first = next;
  }
  let last = pageAt(layout, Math.max(top, bottom - 1e-6));
  if (last < first) last = first;
  return { first, last };
}

/** Grows a range by `extra` pages on each side, clamped to the book (visible ±1, §4). */
export function expandRange(range: PageRange, extra: number, count: number): PageRange {
  if (range.last < range.first) return range;
  return { first: Math.max(0, range.first - extra), last: Math.min(count - 1, range.last + extra) };
}

/** A range grown to whole rows: a spread is mounted with both its pages, never half of it. */
export function wholeRows(layout: PageLayout, range: PageRange): PageRange {
  if (range.last < range.first || layout.count === 0) return range;
  const first = rowOf(layout, range.first);
  const lastRow = rowOf(layout, range.last);
  return { first, last: Math.min(layout.count - 1, lastRow + rowSize(layout, lastRow) - 1) };
}

/**
 * The reader's place, zoom-independent: the page at the top of the viewport and how far down
 * that page the viewport starts (a fraction of its height; negative inside the gap above it).
 */
export function positionAt(layout: PageLayout, scrollTop: number): ViewPosition {
  if (layout.count === 0) return { page: 0, pageOffset: 0, zoom: layout.zoom };
  let page = rowOf(layout, pageAt(layout, scrollTop));
  // In the gap below a row: anchor to the next row instead (a small negative offset).
  if (scrollTop >= at(layout.tops, page) + at(layout.rowHeights, page)) {
    const next = page + rowSize(layout, page);
    if (next < layout.count) page = next;
  }
  const h = at(layout.rowHeights, page) || 1;
  return { page, pageOffset: (scrollTop - at(layout.tops, page)) / h, zoom: layout.zoom };
}

/** scrollTop that puts `position` at the top of the viewport in this layout (any zoom). */
export function scrollTopFor(
  layout: PageLayout,
  position: Pick<ViewPosition, 'page' | 'pageOffset'>,
): number {
  if (layout.count === 0) return 0;
  const page = rowOf(layout, Math.min(layout.count - 1, Math.max(0, Math.round(position.page))));
  const y = at(layout.tops, page) + position.pageOffset * at(layout.rowHeights, page);
  return Math.max(0, y);
}

/**
 * Keeps the point under the pointer still while zooming (Ctrl+wheel, pinch; §T1.1.5): the
 * scrollTop for `next` such that content at viewport y `anchorY` stays at `anchorY`.
 */
export function scrollTopForZoom(
  prev: PageLayout,
  next: PageLayout,
  prevScrollTop: number,
  anchorY: number,
): number {
  const pos = positionAt(prev, prevScrollTop + anchorY);
  return Math.max(0, scrollTopFor(next, pos) - anchorY);
}

/**
 * Zoom (CSS px per point) that fits the most common page width into `availableWidth`. The most
 * common width, not the widest: one fold-out plate shouldn't shrink every page of a book.
 */
export function fitWidthZoom(
  sizes: readonly PageSize[],
  availableWidth: number,
  /** Two-page spreads: two common pages and the gap between them fit the width. */
  spread: { across: 1 | 2; gap: number } = { across: 1, gap: 0 },
): number {
  if (sizes.length === 0 || availableWidth <= 0) return 1;
  const counts = new Map<number, number>();
  for (const [w] of sizes) counts.set(Math.round(w), (counts.get(Math.round(w)) ?? 0) + 1);
  let width = 0;
  let best = -1;
  for (const [w, c] of counts) {
    if (c > best || (c === best && w > width)) {
      width = w;
      best = c;
    }
  }
  if (width <= 0) return 1;
  const room = availableWidth - (spread.across === 2 ? spread.gap : 0);
  return room > 0 ? room / (width * spread.across) : 1;
}

/** Zoom that fits a whole page (most common size) into the viewport. */
export function fitPageZoom(
  sizes: readonly PageSize[],
  availableWidth: number,
  availableHeight: number,
): number {
  const byWidth = fitWidthZoom(sizes, availableWidth);
  const first = sizes[0];
  if (!first || availableHeight <= 0) return byWidth;
  return Math.min(byWidth, availableHeight / first[1]);
}

/** How pages move (T1.7.2c, `page.layout`). */
export type PagingMode = 'continuous' | 'horizontal' | 'single';

/**
 * The page a turn goes to from `page` (page-turn and one-page modes): the first page of the
 * next or previous row (a spread turns as one). Null at either end of the book.
 */
export function turnTarget(layout: PageLayout, page: number, dir: 1 | -1): number | null {
  if (layout.count === 0) return null;
  const row = rowOf(layout, Math.min(layout.count - 1, Math.max(0, page)));
  if (dir === 1) {
    const next = row + rowSize(layout, row);
    return next < layout.count ? next : null;
  }
  return row > 0 ? rowOf(layout, row - 1) : null;
}
