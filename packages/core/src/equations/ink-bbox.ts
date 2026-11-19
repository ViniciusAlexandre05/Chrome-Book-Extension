/**
 * Equation boxes from the page image (T1.2.3, scans). On scanned books the OCR layer has junk or
 * no text for math, so text lines can't outline an equation; the ink can. Grows from the label
 * through bands of ink left of the label column, with prose rows (from the OCR layer, which is
 * reliable for prose) as hard stops. Port of the private ground-truth drafting tool.
 */
import type { Rect } from '../model/records.ts';
import type { GrayBitmap } from './bitmap.ts';
import type { TextBlock } from './labels.ts';
import type { Line } from './lines.ts';

interface Band {
  y0: number;
  y1: number;
  x0: number;
  x1: number;
}

export interface InkBoxOptions {
  /** Device px per point of the bitmap. */
  scale: number;
  inkThreshold?: number;
}

/** Limits in points (as the ground-truth tool). */
const L = {
  /** The label column: equation ink is searched left of block right minus this. */
  labelColumn: 48,
  /** Bands closer than this merge (the strokes of one formula line). */
  mergeGap: 1,
  /** A larger vertical gap between bands ends the equation. */
  maxGap: 10,
  /** A label beside a blank row (centered on a tall matrix) takes the nearest band this close. */
  nearBand: 14,
  /** Thin ink runs at the box edges, this far from the rest, are scan specks. */
  speckGap: 12,
  /** Margins of the page excluded (running heads, page numbers). */
  pageMargin: 30,
};

/**
 * Rows of prose: OCR lines that start at the text block's left margin ("where", "Given", short
 * lines too), tall enough to cover inline super/subscripts. In device px.
 */
export function proseRows(
  lines: readonly Line[],
  block: TextBlock,
  scale: number,
): [number, number][] {
  return lines
    .filter((l) => l.x0 <= block.left + 30)
    .map((l) => [
      Math.round((l.base - l.height * 1.0) * scale),
      Math.round((l.base + l.height * 0.35) * scale),
    ]);
}

/**
 * The equation box for a label whose ink box is `labelBox` (points). `otherLabels`: the other
 * labels on the page (their rows belong to their own equations). Points, top-left origin.
 */
export function inkEquationBox(
  img: GrayBitmap,
  labelBox: Rect,
  block: TextBlock,
  prose: readonly [number, number][],
  otherLabels: readonly Rect[],
  opts: InkBoxOptions,
): Rect {
  const { scale } = opts;
  const threshold = opts.inkThreshold ?? 128;
  const px = (pt: number) => Math.round(pt * scale);
  const ink = (x: number, y: number) => (img.data[y * img.width + x] ?? 255) < threshold;
  const proseRow = (y: number) => prose.some(([a, b]) => y >= a && y <= b);

  // Bands of ink in the body column (left margin .. label column), prose rows skipped.
  const cx0 = Math.max(0, px(block.left - 4));
  const cx1 = Math.min(img.width, px(block.right - L.labelColumn));
  const y0 = px(L.pageMargin);
  const y1 = img.height - px(L.pageMargin);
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
    if (bx0 >= 0 && !proseRow(y)) {
      if (cur && blank <= px(L.mergeGap)) {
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

  // Rects end exclusively (as blobs report them); bands are inclusive pixel ranges.
  const lb: Band = {
    x0: px(labelBox[0]),
    y0: px(labelBox[1]),
    x1: px(labelBox[2]) - 1,
    y1: px(labelBox[3]) - 1,
  };
  const others = otherLabels.map((r) => [px(r[1]), px(r[3])] as const);
  const ownedByOther = (b: Band) => others.some(([a, z]) => b.y0 <= z && b.y1 >= a);
  const mid = (lb.y0 + lb.y1) / 2;
  let start = bands.findIndex((b) => b.y0 <= lb.y1 && b.y1 >= lb.y0);
  if (start < 0) {
    let best = Infinity;
    bands.forEach((b, i) => {
      const d = Math.abs((b.y0 + b.y1) / 2 - mid);
      if (d < best && d < px(L.nearBand)) {
        best = d;
        start = i;
      }
    });
  }
  let box: [number, number, number, number] = [lb.x0, lb.y0, lb.x1, lb.y1];
  if (start >= 0) {
    // An equation never spans a prose line, so a prose row between two bands is a hard stop.
    const gapOk = (a: Band, b: Band) => {
      if (b.y0 - a.y1 > px(L.maxGap)) return false;
      for (let y = a.y1 + 1; y < b.y0; y++) if (proseRow(y)) return false;
      return true;
    };
    let lo = start;
    let hi = start;
    while (lo > 0) {
      const prev = bands[lo - 1];
      const here = bands[lo];
      if (!prev || !here || ownedByOther(prev) || !gapOk(prev, here)) break;
      lo--;
    }
    while (hi < bands.length - 1) {
      const next = bands[hi + 1];
      const here = bands[hi];
      if (!next || !here || ownedByOther(next) || !gapOk(here, next)) break;
      hi++;
    }
    for (let i = lo; i <= hi; i++) {
      const b = bands[i];
      if (!b) continue;
      box = [
        Math.min(box[0], b.x0),
        Math.min(box[1], b.y0),
        Math.max(box[2], b.x1),
        Math.max(box[3], b.y1),
      ];
    }
  }
  box = trimSpecks(ink, box, px(L.speckGap), img);
  const pt = (v: number) => Math.round((v / scale) * 10) / 10;
  return [pt(box[0]), pt(box[1]), pt(box[2] + 1), pt(box[3] + 1)];
}

/** Drops thin ink runs at the box's left/right edges when a wide blank gap isolates them. */
function trimSpecks(
  ink: (x: number, y: number) => boolean,
  box: [number, number, number, number],
  gap: number,
  img: GrayBitmap,
): [number, number, number, number] {
  const [x0, y0, x1, y1] = box;
  const colHas = (x: number) => {
    for (let y = Math.max(0, y0); y <= Math.min(img.height - 1, y1); y++)
      if (ink(x, y)) return true;
    return false;
  };
  const runs: [number, number][] = [];
  let s = -1;
  for (let x = x0; x <= x1 + 1; x++) {
    const has = x <= x1 && colHas(x);
    if (has && s < 0) s = x;
    if (!has && s >= 0) {
      runs.push([s, x - 1]);
      s = -1;
    }
  }
  const thin = (r: [number, number]) => r[1] - r[0] < 4;
  for (;;) {
    const [a, b] = runs;
    if (!a || !b || !thin(a) || b[0] - a[1] <= gap) break;
    runs.shift();
  }
  for (;;) {
    const a = runs.at(-2);
    const b = runs.at(-1);
    if (!a || !b || !thin(b) || b[0] - a[1] <= gap) break;
    runs.pop();
  }
  const first = runs[0];
  const last = runs.at(-1);
  return first && last ? [first[0], y0, last[1], y1] : box;
}
