/**
 * Snip a part of a page (T2.8.6, user request 2026-12-01: "to export to an agent"): the dragged
 * rectangle in page points, and the render scale that keeps it sharp without a huge bitmap.
 */
import type { Rect } from '../model/records.ts';

/** Smaller than this (points, either side) is a tap, not a snip. */
export const MIN_SNIP = 8;

/** Pixels per point to aim for: 4 ≈ 288 dpi, sharp for text and formulas. */
export const SNIP_SCALE = 4;
/** The snip's own pixels at most (keeps a whole-page snip ≈ 16 MB of RGBA). */
export const SNIP_MAX_PIXELS = 4_000_000;
/** The whole page is rendered, then cut: its width in pixels at most. */
export const SNIP_MAX_PAGE_WIDTH = 4096;

/** The rectangle between two drag points, inside the page; null when too small. */
export function snipRect(
  a: { x: number; y: number },
  b: { x: number; y: number },
  page: { width: number; height: number },
): Rect | null {
  const x0 = Math.max(0, Math.min(a.x, b.x));
  const y0 = Math.max(0, Math.min(a.y, b.y));
  const x1 = Math.min(page.width, Math.max(a.x, b.x));
  const y1 = Math.min(page.height, Math.max(a.y, b.y));
  if (x1 - x0 < MIN_SNIP || y1 - y0 < MIN_SNIP) return null;
  return [x0, y0, x1, y1];
}

/** Pixels per point for rendering the page this snip comes from (≥ 1). */
export function snipScale(rect: Rect, pageWidth: number): number {
  const w = rect[2] - rect[0];
  const h = rect[3] - rect[1];
  const byPixels = Math.sqrt(SNIP_MAX_PIXELS / Math.max(1, w * h));
  const byPage = SNIP_MAX_PAGE_WIDTH / Math.max(1, pageWidth);
  return Math.max(1, Math.min(SNIP_SCALE, byPixels, byPage));
}

/** The snip's pixel box inside a page rendered at `scale` (whole pixels, inside the bitmap). */
export function snipPixels(
  rect: Rect,
  scale: number,
  bitmap: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  const x = Math.max(0, Math.floor(rect[0] * scale));
  const y = Math.max(0, Math.floor(rect[1] * scale));
  const right = Math.min(bitmap.width, Math.ceil(rect[2] * scale));
  const bottom = Math.min(bitmap.height, Math.ceil(rect[3] * scale));
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}
