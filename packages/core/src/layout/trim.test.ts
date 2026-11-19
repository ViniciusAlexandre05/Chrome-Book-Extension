import { describe, expect, it } from 'vitest';
import type { GrayBitmap } from '../equations/bitmap.ts';
import { NO_CROP, bookCrops, contentBox, cropForPage, croppedSize, type Crop } from './trim.ts';

/** A white w×h bitmap with ink rectangles `[x0, y0, x1, y1)` in pixels. */
function bitmap(
  w: number,
  h: number,
  rects: [number, number, number, number][],
  specks: [number, number][] = [],
): GrayBitmap {
  const data = new Uint8Array(w * h).fill(250);
  for (const [x0, y0, x1, y1] of rects) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * w + x] = 20;
  }
  for (const [x, y] of specks) data[y * w + x] = 0;
  return { width: w, height: h, data };
}

describe('contentBox', () => {
  it('finds the ink bounding box as fractions', () => {
    const box = contentBox(bitmap(100, 200, [[20, 30, 80, 170]]));
    expect(box).toEqual([0.2, 0.15, 0.8, 0.85]);
  });

  it('joins separate blocks (text, figure, page number)', () => {
    const box = contentBox(
      bitmap(100, 200, [
        [20, 30, 80, 100],
        [10, 120, 60, 150],
        [45, 185, 55, 190],
      ]),
    );
    expect(box).toEqual([0.1, 0.15, 0.8, 0.95]);
  });

  it('ignores lone specks in the margins (scans)', () => {
    const clean = contentBox(bitmap(100, 200, [[20, 30, 80, 170]]));
    const dusty = contentBox(
      bitmap(
        100,
        200,
        [[20, 30, 80, 170]],
        [
          [2, 5],
          [97, 195],
          [1, 100],
        ],
      ),
    );
    expect(dusty).toEqual(clean);
  });

  it('is null for a blank page or an empty bitmap', () => {
    expect(contentBox(bitmap(100, 200, []))).toBeNull();
    expect(contentBox({ width: 0, height: 0, data: new Uint8Array() })).toBeNull();
  });
});

describe('bookCrops', () => {
  const body: Crop = [0.2, 0.1, 0.8, 0.9];
  const pad = 0.015;

  it('crops odd and even pages separately, with padding', () => {
    const boxes: Crop[] = Array.from({ length: 10 }, (_, i) =>
      i % 2 === 0 ? body : ([0.15, 0.1, 0.75, 0.9] as Crop),
    );
    const c = bookCrops(boxes);
    expect(c.even[0]).toBeCloseTo(0.2 - pad);
    expect(c.even[2]).toBeCloseTo(0.8 + pad);
    expect(c.odd[0]).toBeCloseTo(0.15 - pad);
    expect(c.odd[2]).toBeCloseTo(0.75 + pad);
    expect(cropForPage(c, 4)).toBe(c.even);
    expect(cropForPage(c, 5)).toBe(c.odd);
  });

  it('is not undone by a full-bleed cover or figure page', () => {
    const boxes: (Crop | null)[] = Array.from({ length: 40 }, () => body);
    boxes[0] = [0, 0, 1, 1]; // cover
    boxes[20] = [0.01, 0.02, 0.99, 0.98]; // full-bleed plate
    const c = bookCrops(boxes);
    expect(c.even[0]).toBeCloseTo(0.2 - pad);
    expect(c.even[3]).toBeCloseTo(0.9 + pad);
  });

  it('skips blank pages and waits for enough samples', () => {
    expect(bookCrops([body, null, body])).toEqual({ even: NO_CROP, odd: NO_CROP });
    const c = bookCrops([body, null, body, null, body, undefined]);
    expect(c.even).not.toEqual(NO_CROP);
    expect(c.odd).toEqual(NO_CROP);
  });

  it('never crops to something degenerate', () => {
    const tiny: Crop = [0.5, 0.5, 0.51, 0.51];
    expect(bookCrops([tiny, tiny, tiny, tiny, tiny, tiny]).even).toEqual(NO_CROP);
  });
});

describe('croppedSize', () => {
  it('scales the page size by the crop', () => {
    expect(croppedSize([600, 800], [0.1, 0.1, 0.9, 0.85])).toEqual([480, 600]);
    expect(croppedSize([600, 800], NO_CROP)).toEqual([600, 800]);
  });
});
