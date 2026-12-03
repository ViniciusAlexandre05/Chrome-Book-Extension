import type { PageSize, TextBox } from '../model/records.ts';

/**
 * Typed text on notebook pages (§9.1 "write on with the S Pen and type on", T2.5.2). Boxes are in
 * page points, like ink; the view scales them with the page.
 */

/** Text size on the page, points (about 11 pt print at the tablet's notebook width). */
export const TEXT_FONT_PT = 14;
export const TEXT_LINE_HEIGHT = 1.4;
/** A new box's width, points: about half a line of handwriting. */
export const TEXT_BOX_WIDTH = 260;
/** Narrowest box, points (near the right edge a box gets narrower, never thinner than this). */
export const TEXT_BOX_MIN_WIDTH = 80;
/** Kept clear at the page edges, points. */
export const TEXT_MARGIN = 12;
/** Longest text in one box: a guard, far above a note. */
export const TEXT_MAX_LENGTH = 20_000;

/** One line's height, points: a new box's height before anything is typed. */
export const textLineHeight = (): number => TEXT_FONT_PT * TEXT_LINE_HEIGHT;

/**
 * A new box where the page was tapped: its first line centered on the tap, kept inside the page
 * margins, narrower near the right edge.
 */
export function placeTextBox(id: string, size: PageSize, x: number, y: number): TextBox {
  const [pw, ph] = size;
  const h = textLineHeight();
  const left = clamp(x, TEXT_MARGIN, pw - TEXT_MARGIN - TEXT_BOX_MIN_WIDTH);
  const top = clamp(y - h / 2, TEXT_MARGIN, ph - TEXT_MARGIN - h);
  const w = Math.max(TEXT_BOX_MIN_WIDTH, Math.min(TEXT_BOX_WIDTH, pw - TEXT_MARGIN - left));
  return { id, x: left, y: top, w, h, text: '' };
}

/** A box dragged by (dx, dy) points, kept on the page. */
export function moveTextBox(box: TextBox, size: PageSize, dx: number, dy: number): TextBox {
  const [pw, ph] = size;
  return {
    ...box,
    x: clamp(box.x + dx, 0, Math.max(0, pw - box.w)),
    y: clamp(box.y + dy, 0, Math.max(0, ph - Math.min(box.h, ph))),
  };
}

/** The boxes with `box` replacing the one with its id (or added at the end). */
export function upsertTextBox(boxes: readonly TextBox[], box: TextBox): TextBox[] {
  const i = boxes.findIndex((b) => b.id === box.id);
  if (i < 0) return [...boxes, box];
  const out = [...boxes];
  out[i] = box;
  return out;
}

export function removeTextBox(boxes: readonly TextBox[], id: string): TextBox[] {
  return boxes.filter((b) => b.id !== id);
}

/** Boxes worth keeping: an emptied box goes away when it's left. */
export function keptTextBoxes(boxes: readonly TextBox[]): TextBox[] {
  return boxes.filter((b) => b.text.trim() !== '');
}

/**
 * Stored or journaled boxes, validated (the journal is outside the type system): bad entries are
 * dropped, numbers must be finite, text is capped.
 */
export function parseTextBoxes(value: unknown): TextBox[] {
  if (!Array.isArray(value)) return [];
  const out: TextBox[] = [];
  for (const v of value as unknown[]) {
    if (typeof v !== 'object' || v === null) continue;
    const r = v as Record<string, unknown>;
    const nums = [r.x, r.y, r.w, r.h];
    if (typeof r.id !== 'string' || typeof r.text !== 'string') continue;
    if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) continue;
    out.push({
      id: r.id,
      x: r.x as number,
      y: r.y as number,
      w: Math.max(TEXT_BOX_MIN_WIDTH, r.w as number),
      h: Math.max(0, r.h as number),
      text: r.text.slice(0, TEXT_MAX_LENGTH),
    });
  }
  return out;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}
