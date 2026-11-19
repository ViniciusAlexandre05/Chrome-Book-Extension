/**
 * Trim margins (PLAN.md §10.1 "Readable size", T1.1.7): find where the ink is on each page and
 * crop the empty margins away, so text is larger at the same zoom.
 */
import type { PageSize } from '../model/records.ts';
import type { GrayBitmap } from '../equations/bitmap.ts';

/** A crop as fractions of the page, top-left origin: `[x0, y0, x1, y1]` within 0..1. */
export type Crop = readonly [x0: number, y0: number, x1: number, y1: number];

export const NO_CROP: Crop = [0, 0, 1, 1];

export interface ContentBoxOptions {
  /** Gray below this is ink (renders are in the page's own colors: dark on light). */
  inkThreshold?: number;
  /**
   * A row/column counts as content only with at least this fraction of its pixels inked, so
   * scan specks and dust in the margins don't stretch the box.
   */
  minInkFraction?: number;
}

/**
 * Bounding box of the ink on a page render, as fractions; null for a blank page.
 * Meant for small renders (~150 px wide): one pass over every pixel.
 */
export function contentBox(img: GrayBitmap, opts: ContentBoxOptions = {}): Crop | null {
  const threshold = opts.inkThreshold ?? 200;
  const minFrac = opts.minInkFraction ?? 0.004;
  const { width: w, height: h, data } = img;
  if (w === 0 || h === 0) return null;
  const rows = new Uint32Array(h);
  const cols = new Uint32Array(w);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if ((data[row + x] ?? 255) < threshold) {
        rows[y] = (rows[y] ?? 0) + 1;
        cols[x] = (cols[x] ?? 0) + 1;
      }
    }
  }
  // At least 2 px: on a ~150 px render a single dark pixel is a speck, never a line of text.
  const minRow = Math.max(2, Math.ceil(w * minFrac));
  const minCol = Math.max(2, Math.ceil(h * minFrac));
  const first = (a: Uint32Array, min: number) => a.findIndex((v) => v >= min);
  const last = (a: Uint32Array, min: number) => {
    for (let i = a.length - 1; i >= 0; i--) if ((a[i] ?? 0) >= min) return i;
    return -1;
  };
  const y0 = first(rows, minRow);
  const x0 = first(cols, minCol);
  if (y0 < 0 || x0 < 0) return null;
  const y1 = last(rows, minRow);
  const x1 = last(cols, minCol);
  return [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h];
}

function percentile(values: number[], p: number): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))] ?? 0;
}

export interface TrimOptions {
  /** Kept around the content, as a fraction of the page (so text never touches the edge). */
  padding?: number;
  /** Fewer measured pages than this on a side → no crop for that side yet. */
  minSamples?: number;
}

/**
 * One crop for odd and one for even pages (books mirror their margins), from per-page boxes.
 * Percentiles, not the union: a cover, a full-bleed figure or a page-number-only page must not
 * cancel the crop for the whole book. Blank or unmeasured pages are skipped.
 */
export function bookCrops(
  boxes: readonly (Crop | null | undefined)[],
  opts: TrimOptions = {},
): { even: Crop; odd: Crop } {
  const padding = opts.padding ?? 0.015;
  const minSamples = opts.minSamples ?? 3;
  const side = (parity: 0 | 1): Crop => {
    const own = boxes.filter((b, i): b is Crop => i % 2 === parity && !!b);
    if (own.length < minSamples) return NO_CROP;
    // 10th/90th: a few covers or full-bleed plates (outliers) can't widen the crop.
    const lo = (k: 0 | 1) =>
      percentile(
        own.map((b) => b[k]),
        10,
      ) - padding;
    const hi = (k: 2 | 3) =>
      percentile(
        own.map((b) => b[k]),
        90,
      ) + padding;
    const [x0, y0, x1, y1] = [lo(0), lo(1), hi(2), hi(3)];
    const c: Crop = [Math.max(0, x0), Math.max(0, y0), Math.min(1, x1), Math.min(1, y1)];
    // Too small to be sensible (a mostly blank book): don't crop.
    return c[2] - c[0] < 0.2 || c[3] - c[1] < 0.2 ? NO_CROP : c;
  };
  return { even: side(0), odd: side(1) };
}

/** Crop for 0-based page `page` (page 0 is a right-hand page: odd in print, "even" index). */
export function cropForPage(crops: { even: Crop; odd: Crop }, page: number): Crop {
  return page % 2 === 0 ? crops.even : crops.odd;
}

/** Displayed size of a page after cropping, in points. */
export function croppedSize(size: PageSize, crop: Crop): PageSize {
  return [size[0] * (crop[2] - crop[0]), size[1] * (crop[3] - crop[1])];
}
