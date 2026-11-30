/**
 * What to render, at what size, in what order (PLAN.md §4 "Two-stage rendering", "Capped
 * resolution"; T1.1.4 priorities). Pure: the scroller feeds it the view, the scheduler executes.
 */

/** Device-pixel ratio cap: sharper costs memory without visible gain. */
export const MAX_DPR = 2;
/** Per-bitmap pixel cap (~16 MP): larger canvases fail or thrash GPU memory. */
export const MAX_BITMAP_PIXELS = 16_000_000;
/**
 * Whole-page bitmap cap per device class (T2.2.3). Above it, the page is shown stretched and the
 * visible part gets a sharp detail render (§4 "tiles"). On the Tab S6 Lite, three 16 MP pages at
 * 180% cost 150–1500 ms frames on release (texture uploads); 6 MP still fits a landscape
 * fit-width page whole (≈5.4 MP), so ordinary reading stays pixel-exact.
 */
export const MAX_PAGE_PIXELS = { desktop: MAX_BITMAP_PIXELS, tablet: 6_000_000 } as const;
/** Scale of the cheap first stage while scrolling fast. */
export const LOW_RES_FACTOR = 0.5;
/**
 * Scale while flinging very fast (T2.2.3): pages fly past unreadably, and each one still costs
 * a render, a transfer, a draw and a texture upload. A quarter of the low stage's pixels.
 */
export const PREVIEW_FACTOR = 0.25;

export type RenderQuality = 'full' | 'low' | 'preview';

/** Render priority, lower first (T1.1.4): */
export const PRIORITY = {
  visible: 0,
  ahead: 1, // pages in the scroll direction
  behind: 2,
  bookmarked: 3, // marker and Return pages (pre-rendered low-res, §10.2)
  crop: 4, // equation crops (T1.3.1)
} as const;
export type RenderPriority = (typeof PRIORITY)[keyof typeof PRIORITY];

/**
 * Device-pixel width to render a page shown `cssWidth` px wide, for a page of aspect
 * `height / width`. Capped by DPR and by total pixels.
 *
 * Full quality is the exact device width, so the bitmap lands 1:1 on device pixels: even a 0.1%
 * stretch makes the browser resample every pixel and text looks soft. The low-res stage and
 * capped renders are stretched anyway, so they quantize to 16 px for cache reuse.
 */
export function renderWidth(
  cssWidth: number,
  aspect: number,
  dpr: number,
  quality: RenderQuality,
  maxPixels: number = MAX_BITMAP_PIXELS,
): number {
  const ratio = Math.min(MAX_DPR, Math.max(1, dpr || 1));
  const factor = quality === 'low' ? LOW_RES_FACTOR : quality === 'preview' ? PREVIEW_FACTOR : 1;
  const w = cssWidth * ratio * factor;
  const maxW = Math.sqrt(Math.min(maxPixels, MAX_BITMAP_PIXELS) / Math.max(aspect, 1e-3));
  if (w > maxW) return Math.max(16, Math.round(maxW / 16) * 16);
  if (quality === 'full') return Math.max(16, Math.round(w));
  return Math.max(16, Math.round(w / 16) * 16);
}

/**
 * Rounds a CSS-px offset to the device-pixel grid: a canvas at a half-pixel offset blurs.
 * `origin` is where the offset is measured from, in viewport CSS px (a container that itself
 * sits off the grid, e.g. below a toolbar of calc()'d height): the sum lands on the grid.
 */
export function snapToDevice(cssPx: number, dpr: number, origin = 0): number {
  const d = dpr || 1;
  return Math.round((cssPx + origin) * d) / d - origin;
}

/**
 * CSS size that shows a `width`×`height` device-px bitmap 1:1, or null when the DPR is above
 * the cap (the bitmap is upscaled then, so exactness buys nothing).
 */
export function pixelExactCss(
  width: number,
  height: number,
  dpr: number,
): { width: number; height: number } | null {
  const d = dpr || 1;
  if (d < 1 || d > MAX_DPR) return null;
  return { width: width / d, height: height / d };
}

/** A sub-rectangle of a page render, in device px of the page rendered at `width`. */
export interface RenderClip {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WantedRender {
  page: number;
  width: number;
  priority: RenderPriority;
  /** Render only this part (the high-zoom detail render); whole page when absent. */
  clip?: RenderClip;
}

export interface PlanInput {
  /** Visible pages, inclusive. */
  first: number;
  last: number;
  count: number;
  /** -1 up, 0 still, 1 down. */
  direction: -1 | 0 | 1;
  /** Scrolling fast: render cheap low-res first (two-stage rendering). */
  fast: boolean;
  /** Device width wanted at full quality for page i (already DPR/pixel-capped). */
  fullWidth: (page: number) => number;
  /** Device width of the low-res stage for page i. */
  lowWidth: (page: number) => number;
  /** Pages to keep ready at low res: markers and the Return point (§6, §10.2). */
  bookmarked?: readonly number[];
  /** How many pages to prefetch in the scroll direction. */
  ahead?: number;
}

/** The renders that should exist right now, highest priority first, without duplicates. */
export function planRenders(input: PlanInput): WantedRender[] {
  const { first, last, count, direction, fast } = input;
  const ahead = input.ahead ?? 2;
  const out: WantedRender[] = [];
  const seen = new Set<string>();
  const add = (page: number, width: number, priority: RenderPriority) => {
    if (page < 0 || page >= count) return;
    const key = `${page}@${width}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ page, width, priority });
  };
  if (last < first) return out;
  const width = (p: number) => (fast ? input.lowWidth(p) : input.fullWidth(p));

  for (let p = first; p <= last; p++) add(p, width(p), PRIORITY.visible);
  // Ahead: the way the reader is going (down when still, the usual reading direction).
  const dir = direction === -1 ? -1 : 1;
  const edge = dir === 1 ? last : first;
  for (let k = 1; k <= ahead; k++) add(edge + dir * k, width(edge + dir * k), PRIORITY.ahead);
  const back = dir === 1 ? first - 1 : last + 1;
  add(back, width(back), PRIORITY.behind);
  for (const p of input.bookmarked ?? []) add(p, input.lowWidth(p), PRIORITY.bookmarked);
  return out;
}

/**
 * Of the widths cached for a page, the one to show for `wanted`: exact, else the smallest larger
 * one (downscaled looks fine), else the largest smaller one (a blurry preview beats a blank).
 */
export function bestCachedWidth(available: readonly number[], wanted: number): number | null {
  let larger: number | null = null;
  let smaller: number | null = null;
  for (const w of available) {
    if (w === wanted) return w;
    if (w > wanted && (larger === null || w < larger)) larger = w;
    if (w < wanted && (smaller === null || w > smaller)) smaller = w;
  }
  return larger ?? smaller;
}

export const renderKey = (page: number, width: number, clip?: RenderClip): string =>
  clip ? `${page}@${width}#${clip.x},${clip.y},${clip.width},${clip.height}` : `${page}@${width}`;

export function parseRenderKey(
  key: string,
): { page: number; width: number; clipped: boolean } | null {
  const m = /^(\d+)@(\d+)(#[\d,]+)?$/.exec(key);
  return m ? { page: Number(m[1]), width: Number(m[2]), clipped: !!m[3] } : null;
}

/**
 * Snaps a detail clip outwards to a 256-px grid, so small scrolls reuse the same render (and its
 * cache entry) instead of re-rendering a clip shifted by a few pixels.
 */
export function snapClip(clip: RenderClip, pageWidth: number, pageHeight: number): RenderClip {
  const G = 256;
  const x = Math.max(0, Math.floor(clip.x / G) * G);
  const y = Math.max(0, Math.floor(clip.y / G) * G);
  const x1 = Math.min(pageWidth, Math.ceil((clip.x + clip.width) / G) * G);
  const y1 = Math.min(pageHeight, Math.ceil((clip.y + clip.height) / G) * G);
  return { x, y, width: Math.max(1, x1 - x), height: Math.max(1, y1 - y) };
}
