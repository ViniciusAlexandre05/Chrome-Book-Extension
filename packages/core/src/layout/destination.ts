/**
 * PDF destinations (outline entries, links) → a reading position (PDF 32000 §12.3.2.2).
 * Pure: the caller resolves the page and passes the page's view box.
 */
import type { ViewPosition } from '../model/records.ts';

/** Page box as PDF.js gives it in `page.view`: `[x0, y0, x1, y1]`, PDF points, y up. */
export type PageView = readonly [number, number, number, number];

/** Breathing room above the target, in points, so a heading isn't glued to the window edge. */
const ABOVE = 8;

/**
 * Where a destination of kind `kind` with arguments `args` (the array after the page and kind)
 * lands on its page, as a fraction of the page height from the top. Unknown kinds and missing
 * coordinates land at the top of the page.
 */
export function destinationOffset(kind: string, args: readonly unknown[], view: PageView): number {
  const [, y0, , y1] = view;
  const height = y1 - y0;
  if (!(height > 0)) return 0;
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  let top: number | null;
  switch (kind) {
    case 'XYZ': // [left top zoom]
      top = num(args[1]);
      break;
    case 'FitH': // [top]
    case 'FitBH':
      top = num(args[0]);
      break;
    case 'FitR': // [left bottom right top]
      top = num(args[3]);
      break;
    default: // Fit, FitB, FitV, FitBV: the whole page
      top = null;
  }
  if (top === null) return 0;
  const fromTop = y1 - top - ABOVE;
  return Math.min(1, Math.max(0, fromTop / height));
}

export function destinationPosition(
  page: number,
  kind: string,
  args: readonly unknown[],
  view: PageView,
): Pick<ViewPosition, 'page' | 'pageOffset'> {
  return { page, pageOffset: destinationOffset(kind, args, view) };
}
