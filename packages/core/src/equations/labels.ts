/**
 * Equation label detection from text (PLAN.md §3.2 steps 2, 3 and 6; T1.2.2).
 *
 * 2. A candidate is a line segment shaped like `(4.43)` in the outer quarter of the text block,
 *    set apart from the rest of its line (segments are split at wide gaps by `buildLines`).
 * 3. The book's style (label side, label column, numbering depth) is learned from the clean
 *    candidates, and off-style candidates are dropped.
 * 6. On scans, labels the OCR layer garbled (`243`, `2.44`) are kept as candidates only in the
 *    learned label column and named only if they fit the numbering (`nameLabels`).
 */
import type { Rect } from '../model/records.ts';
import { nameLabels, parseLabel, type LabelSource } from './label-names.ts';
import type { Line } from './lines.ts';

/** `(4.43)`, `(A.1)`, `(4.3a)`, `(4.3.2)`: digits or an appendix letter, then dotted numbers. */
export const LABEL_PATTERN = /^\(\s*((?:\d+|[A-Z])(?:\.\d+)+[a-z]?)\s*\)$/;
/** What an OCR layer leaves of a label: digits, maybe a dot, maybe a parenthesis. */
const GARBLED_PATTERN = /^\(?\s*\d+(?:\.\d+)?[a-z]?\s*\)?$/;

export interface TextBlock {
  left: number;
  right: number;
}

/** Most common value (2 pt buckets), so a few long stray lines can't move the edge. */
function mode(values: number[]): number | null {
  const counts = new Map<number, number>();
  for (const v of values)
    counts.set(Math.round(v / 2) * 2, (counts.get(Math.round(v / 2) * 2) ?? 0) + 1);
  let best: number | null = null;
  let bestCount = 0;
  for (const [k, c] of counts) {
    if (c > bestCount) {
      best = k;
      bestCount = c;
    }
  }
  return best;
}

function quantile(values: number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
}

/**
 * The page's text block from its prose: justified lines share their left and right edges, so
 * the most common edges among long lines are the block. Null when the page has too little prose.
 */
export function estimateTextBlock(lines: readonly Line[]): TextBlock | null {
  const widths = lines.map((l) => l.x1 - l.x0);
  if (widths.length === 0) return null;
  const long = lines.filter((l) => l.x1 - l.x0 >= 0.6 * quantile(widths, 0.9));
  if (long.length < 3) return null;
  const x0s = long.map((l) => l.x0);
  const x1s = long.map((l) => l.x1);
  const left = mode(x0s.filter((x) => x <= quantile(x0s, 0.5)));
  const right = mode(x1s.filter((x) => x >= quantile(x1s, 0.5)));
  return left !== null && right !== null && right - left > 50 ? { left, right } : null;
}

export type LabelSide = 'left' | 'right';

export interface LabelCandidate {
  page: number;
  side: LabelSide;
  /** Raw segment text. */
  text: string;
  /** Clean (`(4.43)`) or what an OCR layer left of one. */
  kind: 'clean' | 'garbled';
  /** The segment's box, PDF points, top-left origin. */
  box: Rect;
  /** Dotted depth of a clean label: 1 for `4.43`, 2 for `4.3.2`. */
  depth: number;
  /**
   * Outer edge relative to the page's text block edge (right labels: x1 − block right; left:
   * x0 − block left). Relative, because scans shift odd and even pages differently.
   */
  edgeOffset: number;
}

/** Fraction of the text block width, at each edge, where labels may sit (§3.2: outer 25%). */
const ZONE = 0.25;

/** Label-shaped segments on one page, at either edge of the text block. */
export function findLabelCandidates(
  page: number,
  lines: readonly Line[],
  block: TextBlock,
): LabelCandidate[] {
  const width = block.right - block.left;
  const out: LabelCandidate[] = [];
  for (const line of lines) {
    const segs = line.segments;
    const ends: [LabelSide, (typeof segs)[number] | undefined][] = [
      ['right', segs.at(-1)],
      ['left', segs[0]],
    ];
    for (const [side, seg] of ends) {
      if (!seg) continue;
      const inZone =
        side === 'right'
          ? seg.x0 >= block.right - ZONE * width && seg.x1 <= block.right + 0.1 * width
          : seg.x1 <= block.left + ZONE * width && seg.x0 >= block.left - 0.1 * width;
      if (!inZone) continue;
      // Segments are already split at wide gaps, so an end segment in the zone is set apart from
      // the rest of its line (or alone on it, e.g. beside a tall matrix).
      const text = seg.text.trim();
      const clean = LABEL_PATTERN.exec(text);
      const garbled = !clean && GARBLED_PATTERN.test(text);
      if (!clean && !garbled) continue;
      out.push({
        page,
        side,
        text,
        kind: clean ? 'clean' : 'garbled',
        box: [seg.x0, line.top, seg.x1, line.bottom],
        depth: clean ? (clean[1]?.match(/\./g)?.length ?? 1) : 0,
        edgeOffset: side === 'right' ? seg.x1 - block.right : seg.x0 - block.left,
      });
      break; // a segment can be a label on one side only
    }
  }
  return out;
}

export interface LabelStyle {
  side: LabelSide;
  /** Typical outer edge of labels relative to the text block edge (see `edgeOffset`). */
  column: number;
  depth: number;
  /** Clean labels the style was learned from. */
  samples: number;
}

/** Clean labels needed before the style is trusted (§3.2: "after about 20 pages"). */
export const MIN_STYLE_SAMPLES = 8;

/** The dominant side, column and numbering depth of the clean candidates, or null if too few. */
export function learnStyle(candidates: readonly LabelCandidate[]): LabelStyle | null {
  const clean = candidates.filter((c) => c.kind === 'clean');
  if (clean.length < MIN_STYLE_SAMPLES) return null;
  const right = clean.filter((c) => c.side === 'right').length;
  const side: LabelSide = right * 2 >= clean.length ? 'right' : 'left';
  const own = clean.filter((c) => c.side === side);
  const edges = own.map((c) => c.edgeOffset);
  const depths = own.map((c) => c.depth);
  return {
    side,
    column: quantile(edges, 0.5),
    depth: (mode(depths.map((d) => d * 2)) ?? 2) / 2,
    samples: own.length,
  };
}

/** Column tolerance for garbled candidates, points (OCR boxes sit a few points off the ink). */
const COLUMN_TOLERANCE = 12;

/** Keeps candidates that match the learned style (all clean ones when no style is known yet). */
export function applyStyle(
  candidates: readonly LabelCandidate[],
  style: LabelStyle | null,
): LabelCandidate[] {
  if (!style) return candidates.filter((c) => c.kind === 'clean');
  return candidates.filter((c) => {
    if (c.side !== style.side) return false;
    if (c.kind === 'clean') return c.depth === style.depth;
    return Math.abs(c.edgeOffset - style.column) <= COLUMN_TOLERANCE;
  });
}

export interface DetectedLabel {
  label: string;
  page: number;
  side: LabelSide;
  /** The label's box (its text), PDF points, top-left origin. */
  labelBox: Rect;
  confidence: number;
  source: LabelSource;
}

export interface PageText {
  page: number;
  lines: readonly Line[];
}

/**
 * Labels of a run of pages, in reading order. Learns the style from these pages unless one is
 * given (the indexer learns it once and reuses it). Pure.
 */
export function detectLabels(
  pages: readonly PageText[],
  style?: LabelStyle | null,
): { labels: DetectedLabel[]; style: LabelStyle | null } {
  const all: LabelCandidate[] = [];
  for (const { page, lines } of [...pages].sort((a, b) => a.page - b.page)) {
    const block = estimateTextBlock(lines);
    if (block) all.push(...findLabelCandidates(page, lines, block));
  }
  const learned = style === undefined ? learnStyle(all) : style;
  const kept = applyStyle(all, learned);
  const named = nameLabels(
    kept.map((c) => (c.kind === 'clean' ? { text: c.text } : { garbled: c.text })),
  );
  const labels: DetectedLabel[] = [];
  kept.forEach((c, i) => {
    const n = named[i];
    if (!n || !parseLabel(n.label)) return;
    labels.push({
      label: n.label,
      page: c.page,
      side: c.side,
      labelBox: c.box,
      confidence: n.confidence,
      source: n.source,
    });
  });
  return { labels, style: learned };
}
