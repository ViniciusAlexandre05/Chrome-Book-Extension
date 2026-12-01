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
  /**
   * Where each run's text sits: characters `[from, to)` of `text` span `[x0, x1]`. Lets callers
   * place a substring (a reference link) within the segment. Optional for hand-built segments.
   */
  pieces?: { from: number; to: number; x0: number; x1: number }[];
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
 * Text items in PDF user space → the same items in the page as shown (T2.2.9): its box's origin
 * subtracted and its rotation applied, still y-up with the shown page's height, which is what
 * `textRuns` expects. `viewport` is PDF.js `getViewport({ scale: 1 })`'s `transform` (user space
 * → top-left, y down) and `height`.
 *
 * Without this, a page whose box doesn't start at (0, 0) (common in publisher PDFs with trim or
 * bleed boxes) put every hotspot and equation crop off by that offset, and rotated pages (common
 * in scans) were unreadable.
 */
export function viewportTextItems(
  items: readonly PdfJsTextItem[],
  viewport: { transform: readonly number[]; height: number },
): PdfJsTextItem[] {
  const [va = 1, vb = 0, vc = 0, vd = -1, ve = 0, vf = 0] = viewport.transform;
  const h = viewport.height;
  return items.map((it) => {
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = it.transform;
    // viewport × item (PDF.js Util.transform), then flipped back to y-up.
    const p = [
      va * a + vc * b,
      vb * a + vd * b,
      va * c + vc * d,
      vb * c + vd * d,
      va * e + vc * f + ve,
      vb * e + vd * f + vf,
    ];
    return {
      ...it,
      // `0 - x`, not `-x`: no negative zeros in plain pages' matrices.
      transform: [
        p[0] ?? 0,
        0 - (p[1] ?? 0),
        0 - (p[2] ?? 0),
        0 - (p[3] ?? 0),
        p[4] ?? 0,
        h - (p[5] ?? 0),
      ],
    };
  });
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
/** x of character `index` in a segment, interpolated within its run (glyph widths unknown). */
export function charX(seg: Segment, index: number): number {
  const pieces = seg.pieces ?? [{ from: 0, to: seg.text.length, x0: seg.x0, x1: seg.x1 }];
  for (const p of pieces) {
    if (index <= p.to) {
      // Proportional fonts: weight characters by typical advance width, not equally, so a
      // reference in the middle of a long run lands on its glyphs (hotspot accuracy).
      const total = textWidth(seg.text, p.from, p.to);
      const t = total > 0 ? textWidth(seg.text, p.from, Math.max(p.from, index)) / total : 0;
      return p.x0 + Math.min(1, Math.max(0, t)) * (p.x1 - p.x0);
    }
  }
  return seg.x1;
}

/** Typical advance widths (em) of a proportional text font; good enough to place substrings. */
function advance(ch: string): number {
  if (ch === ' ') return 0.25;
  if ("il.,:;!|'`".includes(ch)) return 0.28;
  if ('jft()[]{}r-/'.includes(ch)) return 0.36;
  if ('mw'.includes(ch)) return 0.76;
  if ('MW'.includes(ch)) return 0.9;
  if (ch >= 'A' && ch <= 'Z') return 0.68;
  if (ch >= '0' && ch <= '9') return 0.5;
  return 0.5;
}

function textWidth(text: string, from: number, to: number): number {
  let w = 0;
  for (let i = from; i < to && i < text.length; i++) w += advance(text[i] ?? ' ');
  return w;
}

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
        seg = {
          text: r.text,
          x0: r.x0,
          x1: r.x1,
          runCount: 1,
          pieces: [{ from: 0, to: r.text.length, x0: r.x0, x1: r.x1 }],
        };
        segments.push(seg);
        continue;
      }
      // Overlapping or touching runs (split labels, kerned OCR pieces) join without a space.
      const space = gap > wordGap * height && !seg.text.endsWith(' ') && !r.text.startsWith(' ');
      const from = seg.text.length + (space ? 1 : 0);
      seg.text += (space ? ' ' : '') + r.text;
      seg.pieces?.push({ from, to: seg.text.length, x0: r.x0, x1: r.x1 });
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
