/**
 * Line builder (PLAN.md §3.2 step 1, T1.2.1): PDF.js text items → lines → segments.
 *
 * PDF.js splits text unpredictably: a label arrives as `(`, `4.43`, `)`; OCR layers split words;
 * superscripts sit slightly off the baseline. Lines group runs whose baselines are within
 * 0.3 × font height; inside a line, runs are joined in x order with a space only where the gap
 * looks like a word break, and a wide gap starts a new *segment* (an equation and its label are
 * two segments of one line). Geometry is in PDF points, top-left origin.
 */

/** A PDF.js text item reduced to what layout needs. */
export interface TextRun {
  text: string;
  x0: number;
  x1: number;
  /** Baseline y, top-left origin. */
  base: number;
  /** Font height (≈ em size), points. */
  height: number;
}

export interface Segment {
  text: string;
  x0: number;
  x1: number;
  /** Runs joined into this segment (a split label is several). */
  runCount: number;
}

export interface Line {
  /** Text of all segments, separated by a single space. */
  text: string;
  base: number;
  /** Bounding box of the line's runs (top/bottom from the font heights). */
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  /** Typical font height of the line. */
  height: number;
  segments: Segment[];
}

/** The parts of a PDF.js `TextItem` the builder uses. */
export interface PdfJsTextItem {
  str: string;
  /** `[a, b, c, d, e, f]`: text matrix; `e, f` is the run's origin, y up. */
  transform: readonly number[];
  width: number;
  height: number;
}

/**
 * PDF.js text items → runs in top-left page space. Empty and whitespace-only items are dropped
 * (their spacing is recovered from positions); rotated text (vertical margins, figure labels)
 * is skipped, since equation labels are always horizontal.
 */
export function textRuns(items: readonly PdfJsTextItem[], pageHeight: number): TextRun[] {
  const out: TextRun[] = [];
  for (const it of items) {
    const text = it.str.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = it.transform;
    if (Math.abs(b) > 1e-3 || Math.abs(c) > 1e-3 || a <= 0) continue; // rotated or mirrored
    const height = it.height > 0 ? it.height : Math.abs(d);
    if (!(height > 0) || !(it.width >= 0)) continue;
    out.push({ text, x0: e, x1: e + it.width, base: pageHeight - f, height });
  }
  return out;
}

export interface LineOptions {
  /** Baselines within this × font height belong to one line (spec: 0.3). */
  baselineTolerance?: number;
  /** A gap wider than this × font height between runs is a word space. */
  wordGap?: number;
  /** A gap wider than this × font height starts a new segment. */
  segmentGap?: number;
}

const median = (values: number[]): number => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

/** Groups runs into lines, top to bottom, each with its segments left to right. */
export function buildLines(runs: readonly TextRun[], opts: LineOptions = {}): Line[] {
  const tol = opts.baselineTolerance ?? 0.3;
  const wordGap = opts.wordGap ?? 0.2;
  const segmentGap = opts.segmentGap ?? 1.8;

  // Sort by baseline; group greedily against the group's running median baseline, so one
  // superscript can't drag a line off its baseline.
  const sorted = [...runs].sort((a, b) => a.base - b.base || a.x0 - b.x0);
  const groups: TextRun[][] = [];
  let current: TextRun[] = [];
  let currentBase = 0;
  let currentHeight = 0;
  for (const r of sorted) {
    const h = Math.max(r.height, currentHeight);
    if (current.length > 0 && Math.abs(r.base - currentBase) <= tol * h) {
      current.push(r);
      currentBase = median(current.map((x) => x.base));
      currentHeight = median(current.map((x) => x.height));
    } else {
      if (current.length) groups.push(current);
      current = [r];
      currentBase = r.base;
      currentHeight = r.height;
    }
  }
  if (current.length) groups.push(current);

  return groups.map((group) => {
    const byX = [...group].sort((a, b) => a.x0 - b.x0);
    const height = median(byX.map((r) => r.height));
    const segments: Segment[] = [];
    let seg: Segment | null = null;
    for (const r of byX) {
      const gap = seg ? r.x0 - seg.x1 : Infinity;
      if (!seg || gap > segmentGap * height) {
        seg = { text: r.text, x0: r.x0, x1: r.x1, runCount: 1 };
        segments.push(seg);
        continue;
      }
      // Overlapping or touching runs (split labels, kerned OCR pieces) join without a space.
      const space = gap > wordGap * height && !seg.text.endsWith(' ') && !r.text.startsWith(' ');
      seg.text += (space ? ' ' : '') + r.text;
      seg.x1 = Math.max(seg.x1, r.x1);
      seg.runCount++;
    }
    const base = median(byX.map((r) => r.base));
    return {
      text: segments.map((s) => s.text).join(' '),
      base,
      x0: Math.min(...byX.map((r) => r.x0)),
      x1: Math.max(...byX.map((r) => r.x1)),
      top: Math.min(...byX.map((r) => r.base - r.height)),
      bottom: Math.max(...byX.map((r) => r.base + r.height * 0.25)),
      height,
      segments,
    };
  });
}
