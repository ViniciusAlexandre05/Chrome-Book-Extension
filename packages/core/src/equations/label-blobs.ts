import type { Rect } from '../model/records.ts';
import type { GrayBitmap } from './bitmap.ts';

/**
 * Finds equation-label blobs in a page image (PLAN.md §3.2 step 6): small ink clusters in the
 * label column at the edge of the text block, separated from the equation by a wide gap. This
 * finds labels the scan's OCR layer garbled or dropped; their names come from `nameLabels`.
 *
 * The bitmap must be dark ink on a light page: render without theme `pageColors`.
 * Tuned on a real scanned textbook (98/98 labels, no false positives on one chapter); the
 * limits are in points so they don't depend on render scale.
 */
export interface LabelBlobOptions {
  /** Device pixels per PDF point of the bitmap. */
  scale: number;
  side: 'right' | 'left';
  /** Text block edge on the label side, in points: right edge for right labels, left for left. */
  textEdge: number;
  /** Ignore this many points at the top and bottom (running heads, page numbers). */
  skipTop?: number;
  skipBottom?: number;
  /** Gray level below which a pixel counts as ink. */
  inkThreshold?: number;
}

/** Limits in points, measured on real labels like `(4.43)` at ~10 pt type. */
const LIMITS = {
  /** The label column reaches this far into the text block… */
  columnInside: 48,
  /** …and this far past its edge (labels overhang slightly on scans). */
  columnOutside: 10,
  minHeight: 5,
  maxHeight: 16,
  minWidth: 14,
  maxWidth: 42,
  /** Vertical gaps up to this are bridged (the dot and parentheses of one label). */
  mergeGap: 1.5,
  /** Blank space required between the label and the equation. */
  isolationFrom: 2,
  isolationTo: 16,
};

interface Band {
  y0: number;
  y1: number;
  x0: number;
  x1: number;
}

/** Label blobs as page rects in points (top-left origin), top to bottom. */
export function findLabelBlobs(img: GrayBitmap, opts: LabelBlobOptions): Rect[] {
  const { scale, side, textEdge, skipTop = 30, skipBottom = 30, inkThreshold = 128 } = opts;
  if (!(scale > 0)) throw new RangeError(`bad scale ${scale}`);
  const px = (pt: number) => Math.round(pt * scale);
  const ink = (x: number, y: number) => (img.data[y * img.width + x] ?? 255) < inkThreshold;

  const [c0, c1] =
    side === 'right'
      ? [px(textEdge - LIMITS.columnInside), px(textEdge + LIMITS.columnOutside)]
      : [px(textEdge - LIMITS.columnOutside), px(textEdge + LIMITS.columnInside)];
  const cx0 = Math.max(0, c0);
  const cx1 = Math.min(img.width, c1);
  const y0 = Math.max(0, px(skipTop));
  const y1 = Math.min(img.height, img.height - px(skipBottom));

  // Rows with ink inside the column, merged into bands across small gaps.
  const bands: Band[] = [];
  let cur: Band | null = null;
  let blank = 0;
  for (let y = y0; y < y1; y++) {
    let bx0 = -1;
    let bx1 = -1;
    for (let x = cx0; x < cx1; x++) {
      if (ink(x, y)) {
        if (bx0 < 0) bx0 = x;
        bx1 = x;
      }
    }
    if (bx0 >= 0) {
      if (cur && blank <= px(LIMITS.mergeGap)) {
        cur.y1 = y;
        cur.x0 = Math.min(cur.x0, bx0);
        cur.x1 = Math.max(cur.x1, bx1);
      } else {
        cur = { y0: y, y1: y, x0: bx0, x1: bx1 };
        bands.push(cur);
      }
      blank = 0;
    } else {
      blank++;
    }
  }

  const anyInk = (xa: number, xb: number, ya: number, yb: number) => {
    for (let y = Math.max(0, ya); y <= Math.min(img.height - 1, yb); y++) {
      for (let x = Math.max(0, xa); x <= Math.min(img.width - 1, xb); x++)
        if (ink(x, y)) return true;
    }
    return false;
  };

  const out: Rect[] = [];
  for (const b of bands) {
    const h = (b.y1 - b.y0) / scale;
    const w = (b.x1 - b.x0) / scale;
    if (h < LIMITS.minHeight || h > LIMITS.maxHeight) continue;
    if (w < LIMITS.minWidth || w > LIMITS.maxWidth) continue;
    // Something touching the blob on the equation side means it's part of a longer line.
    const isolated =
      side === 'right'
        ? !anyInk(b.x0 - px(LIMITS.isolationTo), b.x0 - px(LIMITS.isolationFrom), b.y0, b.y1)
        : !anyInk(b.x1 + px(LIMITS.isolationFrom), b.x1 + px(LIMITS.isolationTo), b.y0, b.y1);
    if (!isolated) continue;
    out.push([b.x0 / scale, b.y0 / scale, (b.x1 + 1) / scale, (b.y1 + 1) / scale]);
  }
  return out;
}
