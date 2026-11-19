import { describe, expect, it } from 'vitest';
import type { Rect } from '../model/records.ts';
import type { GrayBitmap } from './bitmap.ts';
import { inkEquationBox } from './ink-bbox.ts';

const SCALE = 2;
/** A 612×792 pt page at 2 px/pt with ink rectangles given in points. */
function page(rects: Rect[]): GrayBitmap {
  const width = 612 * SCALE;
  const height = 792 * SCALE;
  const data = new Uint8Array(width * height).fill(250);
  for (const [x0, y0, x1, y1] of rects) {
    for (let y = y0 * SCALE; y < y1 * SCALE; y++) {
      for (let x = x0 * SCALE; x < x1 * SCALE; x++) data[y * width + x] = 20;
    }
  }
  return { width, height, data };
}
const block = { left: 72, right: 540 };

describe('inkEquationBox', () => {
  it('grows from the label through the lines of a multi-line equation, stopping at prose', () => {
    const label: Rect = [510, 312, 538, 322];
    const img = page([
      [72, 270, 540, 280], // prose above
      [200, 296, 400, 306], // equation line 1
      [180, 310, 420, 324], // equation line 2 (beside the label)
      [210, 328, 380, 338], // equation line 3
      label,
      [72, 360, 540, 370], // prose below
    ]);
    // Prose rows come from the OCR layer (the lines at the left margin).
    const prose: [number, number][] = [
      [268 * SCALE, 282 * SCALE],
      [358 * SCALE, 372 * SCALE],
    ];
    expect(inkEquationBox(img, label, block, prose, [], { scale: SCALE })).toEqual([
      180, 296, 538, 338,
    ]);
  });

  it("doesn't take bands that belong to another label's equation", () => {
    const l1: Rect = [510, 300, 538, 310];
    const l2: Rect = [510, 316, 538, 326];
    const img = page([[200, 300, 400, 310], [200, 316, 400, 326], l1, l2]);
    expect(inkEquationBox(img, l1, block, [], [l2], { scale: SCALE })).toEqual([
      200, 300, 538, 310,
    ]);
  });

  it('drops an isolated speck at the edge of the box', () => {
    const label: Rect = [510, 300, 538, 310];
    const img = page([[200, 300, 400, 310], [100, 304, 101, 305], label]);
    expect(inkEquationBox(img, label, block, [], [], { scale: SCALE })[0]).toBe(200);
  });

  it('falls back to the label box when no ink is near', () => {
    const label: Rect = [510, 300, 538, 310];
    expect(inkEquationBox(page([label]), label, block, [], [], { scale: SCALE })).toEqual(label);
  });
});
