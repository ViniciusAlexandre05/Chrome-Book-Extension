import { describe, expect, it } from 'vitest';
import {
  MIN_SNIP,
  SNIP_MAX_PAGE_WIDTH,
  SNIP_MAX_PIXELS,
  SNIP_SCALE,
  snipPixels,
  snipRect,
  snipScale,
} from './snip.ts';

const page = { width: 612, height: 792 };

describe('snip (T2.8.6)', () => {
  it('the rectangle between two points, whichever way it was dragged', () => {
    expect(snipRect({ x: 300, y: 200 }, { x: 100, y: 50 }, page)).toEqual([100, 50, 300, 200]);
  });

  it('is kept inside the page', () => {
    expect(snipRect({ x: -20, y: -5 }, { x: 900, y: 1000 }, page)).toEqual([0, 0, 612, 792]);
  });

  it('a tap or a thin line is no snip', () => {
    expect(snipRect({ x: 10, y: 10 }, { x: 12, y: 300 }, page)).toBeNull();
    expect(snipRect({ x: 10, y: 10 }, { x: 10 + MIN_SNIP, y: 10 + MIN_SNIP }, page)).not.toBeNull();
  });

  it('a formula renders at the full scale', () => {
    expect(snipScale([100, 100, 400, 160], page.width)).toBe(SNIP_SCALE);
  });

  it('a whole page is limited by the pixel budget', () => {
    const s = snipScale([0, 0, 612, 792], page.width);
    expect(612 * 792 * s * s).toBeLessThanOrEqual(SNIP_MAX_PIXELS + 1);
    expect(s).toBeGreaterThan(2);
  });

  it('a very wide page is limited by the page width, never below 1', () => {
    expect(snipScale([0, 0, 50, 50], 2000)).toBeCloseTo(SNIP_MAX_PAGE_WIDTH / 2000);
    expect(snipScale([0, 0, 50, 50], 1e6)).toBe(1);
  });

  it('pixel box: whole pixels covering the rectangle, inside the bitmap', () => {
    expect(snipPixels([10.2, 20.7, 30.1, 40], 2, { width: 100, height: 100 })).toEqual({
      x: 20,
      y: 41,
      width: 41,
      height: 39,
    });
    expect(snipPixels([0, 0, 612, 792], 1, { width: 600, height: 790 })).toEqual({
      x: 0,
      y: 0,
      width: 600,
      height: 790,
    });
  });
});
