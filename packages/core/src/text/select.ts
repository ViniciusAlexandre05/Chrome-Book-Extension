/**
 * Copy text from a page (T2.8.5, user request 2026-12-01): a drag from one point to another
 * selects the text between them in reading order, like selecting with a highlighter. Built on
 * the equation line builder, so split runs and OCR layers join the same way. Page space
 * (points, top-left origin).
 *
 * Reading order is line by line, top to bottom: two columns on one baseline read across (rare in
 * textbooks; a known limit).
 */
import { charX, type Line } from '../equations/lines.ts';
import type { Rect } from '../model/records.ts';

/** A position between two characters of a line's `text`. */
export interface Caret {
  line: number;
  char: number;
}

/** x of every boundary 0..text.length of a line's text (segments joined by one space). */
function boundaries(line: Line): number[] {
  const xs: number[] = [];
  line.segments.forEach((seg, k) => {
    if (k > 0) xs.push(line.segments[k - 1]?.x1 ?? seg.x0); // the joining space
    for (let i = 0; i < seg.text.length; i++) xs.push(charX(seg, i));
    if (k === line.segments.length - 1) xs.push(seg.x1);
  });
  return xs;
}

/** The caret nearest a point: the line under it (or nearest), the character edge nearest x. */
export function caretAt(lines: readonly Line[], x: number, y: number): Caret | null {
  let best = -1;
  let bestDist = Infinity;
  lines.forEach((l, i) => {
    const d = y < l.top ? l.top - y : y > l.bottom ? y - l.bottom : 0;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  const line = lines[best];
  if (!line) return null;
  const xs = boundaries(line);
  let char = 0;
  let near = Infinity;
  xs.forEach((bx, i) => {
    const d = Math.abs(bx - x);
    if (d < near) {
      near = d;
      char = i;
    }
  });
  return { line: best, char };
}

function ordered(a: Caret, b: Caret): [Caret, Caret] {
  return a.line < b.line || (a.line === b.line && a.char <= b.char) ? [a, b] : [b, a];
}

/** Each line's selected [from, to) characters, in order (empty selections left out). */
function spans(lines: readonly Line[], a: Caret, b: Caret) {
  const [s, e] = ordered(a, b);
  const out: { line: Line; index: number; from: number; to: number }[] = [];
  for (let i = s.line; i <= e.line; i++) {
    const line = lines[i];
    if (!line) continue;
    const from = i === s.line ? s.char : 0;
    const to = i === e.line ? e.char : line.text.length;
    if (to > from) out.push({ line, index: i, from, to });
  }
  return out;
}

/**
 * The selected text. Lines of one paragraph join with a space (a word hyphenated across the
 * break is rejoined); a taller gap between lines (a new paragraph, a displayed equation) is a
 * line break.
 */
export function selectionText(lines: readonly Line[], a: Caret, b: Caret): string {
  let out = '';
  let prev: Line | null = null;
  for (const { line, from, to } of spans(lines, a, b)) {
    const part = line.text.slice(from, to).trim();
    if (!part) continue;
    if (prev) {
      const gap = line.top - prev.bottom;
      if (gap > 0.8 * Math.max(prev.height, line.height)) out += '\n';
      else if (/[a-z]-$/i.test(out) && /^[a-z]/.test(part)) out = out.slice(0, -1);
      else out += ' ';
    }
    out += part;
    prev = line;
  }
  return out;
}

/** Boxes to highlight the selection, one per line part. */
export function selectionRects(lines: readonly Line[], a: Caret, b: Caret): Rect[] {
  return spans(lines, a, b).map(({ line, from, to }) => {
    const xs = boundaries(line);
    return [xs[from] ?? line.x0, line.top, xs[to] ?? line.x1, line.bottom];
  });
}
