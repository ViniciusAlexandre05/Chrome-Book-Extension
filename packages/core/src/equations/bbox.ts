/**
 * Equation area (PLAN.md §3.2 step 4, T1.2.3): grow from the label's line up and down through
 * the equation's lines, stopping at prose, at another equation's label, or at a large gap.
 * Handles multi-line equations (the label may sit on any of their lines).
 */
import type { Rect } from '../model/records.ts';
import type { TextBlock } from './labels.ts';
import type { Line } from './lines.ts';

export interface BboxOptions {
  /** A line whose text (labels excluded) starts within this fraction of the block width from
   * its left edge is prose: display math is indented or centered. */
  marginFraction?: number;
  /** A vertical gap above this × line height ends the equation. */
  maxGap?: number;
}

/** Index of the line holding a label at `labelBox` (same baseline band), or -1. */
export function lineOfLabel(lines: readonly Line[], labelBox: Rect): number {
  const mid = (labelBox[1] + labelBox[3]) / 2;
  let best = -1;
  let bestDist = Infinity;
  lines.forEach((l, i) => {
    const overlaps = l.segments.some((s) => s.x0 < labelBox[2] && s.x1 > labelBox[0]);
    const d = Math.abs((l.top + l.bottom) / 2 - mid);
    if (overlaps && d < bestDist && d <= Math.max(l.height, 6)) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}

/**
 * The equation's box: the union of its lines (label included), PDF points, top-left origin.
 * `labelLines` are lines holding any label on the page (each belongs to its own equation).
 */
export function equationBox(
  lines: readonly Line[],
  labelLine: number,
  labelBox: Rect,
  block: TextBlock,
  labelLines: ReadonlySet<number>,
  opts: BboxOptions = {},
): Rect {
  const margin = (opts.marginFraction ?? 0.04) * (block.right - block.left);
  const maxGap = opts.maxGap ?? 1.2;
  const start = lines[labelLine];
  if (!start) return labelBox;

  /** Prose: its non-label text starts at the left margin of the text block. */
  const isProse = (l: Line): boolean => {
    const body = l.segments.filter((s) => !(s.x0 >= labelBox[0] - 1 && s.x1 <= labelBox[2] + 1));
    const first = body[0];
    return !!first && first.x0 <= block.left + margin;
  };
  const gapOk = (upper: Line, lower: Line) =>
    lower.top - upper.bottom <= maxGap * Math.max(upper.height, lower.height);

  let lo = labelLine;
  while (lo > 0) {
    const prev = lines[lo - 1];
    const cur = lines[lo];
    if (!prev || !cur || labelLines.has(lo - 1) || isProse(prev) || !gapOk(prev, cur)) break;
    lo--;
  }
  let hi = labelLine;
  while (hi < lines.length - 1) {
    const next = lines[hi + 1];
    const cur = lines[hi];
    if (!next || !cur || labelLines.has(hi + 1) || isProse(next) || !gapOk(cur, next)) break;
    hi++;
  }
  // The label's own line may be prose-like only because of a left label; it always counts.
  let box: Rect = [...labelBox];
  for (let i = lo; i <= hi; i++) {
    const l = lines[i];
    if (!l) continue;
    box = [
      Math.min(box[0], l.x0),
      Math.min(box[1], l.top),
      Math.max(box[2], l.x1),
      Math.max(box[3], l.bottom),
    ];
  }
  return box;
}
