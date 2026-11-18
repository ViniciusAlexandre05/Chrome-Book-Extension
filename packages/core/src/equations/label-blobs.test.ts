import { describe, expect, it } from 'vitest';
import { cropGray, encodePgm, grayFromRgba, upscaleGray, type GrayBitmap } from './bitmap.ts';
import { findLabelBlobs } from './label-blobs.ts';

/** A 612×792 pt page at `scale` px/pt, white, with ink rectangles given in points. */
function page(scale: number, rects: [number, number, number, number][]): GrayBitmap {
  const width = Math.round(612 * scale);
  const height = Math.round(792 * scale);
  const data = new Uint8Array(width * height).fill(250);
  for (const [x0, y0, x1, y1] of rects) {
    for (let y = Math.round(y0 * scale); y < Math.round(y1 * scale); y++) {
      for (let x = Math.round(x0 * scale); x < Math.round(x1 * scale); x++)
        data[y * width + x] = 20;
    }
  }
  return { width, height, data };
}

const TEXT_RIGHT = 540;
// An equation line ending well before the label column, and a label `(4.43)` ~26×10 pt.
const EQUATION: [number, number, number, number] = [200, 300, 420, 312];
const LABEL: [number, number, number, number] = [510, 301, 536, 311];

describe('findLabelBlobs', () => {
  it('finds an isolated label in the right column, in points', () => {
    for (const scale of [1.5, 2, 3]) {
      const blobs = findLabelBlobs(page(scale, [EQUATION, LABEL]), {
        scale,
        side: 'right',
        textEdge: TEXT_RIGHT,
      });
      expect(blobs).toHaveLength(1);
      const [x0, y0, x1, y1] = blobs[0]!;
      const tol = 1 / scale + 0.01;
      expect(Math.abs(x0 - LABEL[0])).toBeLessThanOrEqual(tol);
      expect(Math.abs(y0 - LABEL[1])).toBeLessThanOrEqual(tol);
      expect(Math.abs(x1 - LABEL[2])).toBeLessThanOrEqual(tol);
      expect(Math.abs(y1 - LABEL[3])).toBeLessThanOrEqual(tol);
    }
  });

  it('merges the pieces of one label across a small vertical gap', () => {
    // e.g. a parenthesis taller than the digits, drawn as two pieces 1 pt apart.
    const blobs = findLabelBlobs(
      page(2, [
        [510, 301, 536, 305],
        [510, 306, 536, 311],
      ]),
      {
        scale: 2,
        side: 'right',
        textEdge: TEXT_RIGHT,
      },
    );
    expect(blobs).toHaveLength(1);
  });

  it('rejects prose that runs into the column (no isolation gap)', () => {
    const prose: [number, number, number, number] = [72, 400, 538, 410];
    expect(
      findLabelBlobs(page(2, [prose]), { scale: 2, side: 'right', textEdge: TEXT_RIGHT }),
    ).toEqual([]);
  });

  it('rejects ink touching the label on the equation side', () => {
    const eqNear: [number, number, number, number] = [300, 301, 505, 311]; // 5 pt gap < 16 pt
    expect(
      findLabelBlobs(page(2, [eqNear, LABEL]), { scale: 2, side: 'right', textEdge: TEXT_RIGHT }),
    ).toEqual([]);
  });

  it('rejects blobs of the wrong size (figure parts, specks, tall matrices)', () => {
    const speck: [number, number, number, number] = [520, 100, 522, 102];
    const tall: [number, number, number, number] = [510, 200, 536, 230];
    const narrow: [number, number, number, number] = [528, 500, 536, 510];
    expect(
      findLabelBlobs(page(2, [speck, tall, narrow]), {
        scale: 2,
        side: 'right',
        textEdge: TEXT_RIGHT,
      }),
    ).toEqual([]);
  });

  it('ignores running heads and page numbers in the top and bottom margins', () => {
    const header: [number, number, number, number] = [510, 10, 536, 20];
    const footer: [number, number, number, number] = [510, 775, 536, 785];
    expect(
      findLabelBlobs(page(2, [header, footer]), { scale: 2, side: 'right', textEdge: TEXT_RIGHT }),
    ).toEqual([]);
  });

  it('handles left-side labels', () => {
    const left: [number, number, number, number] = [74, 301, 100, 311];
    const eq: [number, number, number, number] = [180, 300, 400, 312];
    const blobs = findLabelBlobs(page(2, [left, eq]), { scale: 2, side: 'left', textEdge: 72 });
    expect(blobs).toHaveLength(1);
    expect(blobs[0]![0]).toBeCloseTo(74, 0);
  });

  it('returns several labels top to bottom', () => {
    const blobs = findLabelBlobs(
      page(2, [
        [510, 500, 536, 510],
        [510, 300, 536, 310],
        [510, 650, 536, 660],
      ]),
      { scale: 2, side: 'right', textEdge: TEXT_RIGHT },
    );
    expect(blobs.map((b) => Math.round(b[1]))).toEqual([300, 500, 650]);
  });

  it('rejects a non-positive scale', () => {
    expect(() => findLabelBlobs(page(1, []), { scale: 0, side: 'right', textEdge: 1 })).toThrow(
      RangeError,
    );
  });
});

describe('bitmap helpers', () => {
  it('grayFromRgba uses luma and composites alpha over white', () => {
    const g = grayFromRgba(
      new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0, 255, 0, 0, 255]),
      4,
      1,
    );
    expect([...g.data]).toEqual([0, 255, 255, 76]);
    expect(() => grayFromRgba(new Uint8Array(3), 1, 1)).toThrow(RangeError);
  });

  it('cropGray copies a region and pads outside with white', () => {
    const src: GrayBitmap = { width: 3, height: 2, data: new Uint8Array([1, 2, 3, 4, 5, 6]) };
    expect([...cropGray(src, [1, 0, 3, 2]).data]).toEqual([2, 3, 5, 6]);
    expect([...cropGray(src, [2, 1, 4, 3]).data]).toEqual([6, 255, 255, 255]);
    expect(cropGray(src, [2, 2, 1, 1]).data.length).toBe(0);
  });

  it('upscaleGray repeats pixels', () => {
    const up = upscaleGray({ width: 2, height: 1, data: new Uint8Array([10, 20]) }, 2);
    expect(up).toMatchObject({ width: 4, height: 2 });
    expect([...up.data]).toEqual([10, 10, 20, 20, 10, 10, 20, 20]);
    expect(() => upscaleGray(up, 1.5)).toThrow(RangeError);
  });

  it('encodePgm writes a P5 header followed by the pixels', () => {
    const pgm = encodePgm({ width: 2, height: 1, data: new Uint8Array([0, 255]) });
    expect(String.fromCharCode(...pgm.slice(0, 11))).toBe('P5\n2 1\n255\n');
    expect([...pgm.slice(11)]).toEqual([0, 255]);
    expect(() => encodePgm({ width: 2, height: 2, data: new Uint8Array(3) })).toThrow(RangeError);
  });
});
