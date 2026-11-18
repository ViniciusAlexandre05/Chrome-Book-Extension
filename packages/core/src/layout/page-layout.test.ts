import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { PageSize } from '../model/records.ts';
import {
  computeLayout,
  expandRange,
  fitPageZoom,
  fitWidthZoom,
  pageAt,
  positionAt,
  scrollTopFor,
  scrollTopForZoom,
  visibleRange,
} from './page-layout.ts';

const LETTER: PageSize = [612, 792];
const book = (n: number, size: PageSize = LETTER) => Array.from({ length: n }, () => size);
const opts = { zoom: 1, gap: 8, padding: 16 };

describe('computeLayout', () => {
  it('stacks pages with gaps and padding', () => {
    const l = computeLayout(book(3), opts);
    expect([...l.tops]).toEqual([16, 16 + 792 + 8, 16 + 2 * (792 + 8)]);
    expect(l.totalHeight).toBe(16 + 3 * 792 + 2 * 8 + 16);
    expect(l.maxWidth).toBe(612);
  });

  it('scales with zoom and handles mixed sizes', () => {
    const l = computeLayout([LETTER, [792, 612]], { zoom: 2, gap: 0, padding: 0 });
    expect([...l.heights]).toEqual([1584, 1224]);
    expect([...l.widths]).toEqual([1224, 1584]);
    expect(l.maxWidth).toBe(1584);
  });

  it('handles an empty book and rejects a bad zoom', () => {
    expect(computeLayout([], opts).totalHeight).toBe(32);
    expect(() => computeLayout(book(1), { ...opts, zoom: 0 })).toThrow(RangeError);
  });

  it('lays out 1,000 pages fast enough for every zoom step', () => {
    const t = Date.now();
    for (let i = 0; i < 50; i++) computeLayout(book(1000), { ...opts, zoom: 1 + i / 50 });
    // Budget: one zoom step must be far below a frame.
    expect((Date.now() - t) / 50).toBeLessThan(2);
  });
});

describe('pageAt / visibleRange', () => {
  const l = computeLayout(book(10), opts); // pages 800 px apart

  it('finds the page under a y coordinate', () => {
    expect(pageAt(l, 0)).toBe(0);
    expect(pageAt(l, 16)).toBe(0);
    expect(pageAt(l, 816)).toBe(1);
    expect(pageAt(l, 1e9)).toBe(9);
  });

  it('returns the pages intersecting the viewport', () => {
    expect(visibleRange(l, 0, 500)).toEqual({ first: 0, last: 0 });
    expect(visibleRange(l, 700, 200)).toEqual({ first: 0, last: 1 });
    expect(visibleRange(l, 1e9, 500)).toEqual({ first: 9, last: 9 });
  });

  it('skips a page that only touches the viewport through a gap', () => {
    // Viewport starts inside the gap after page 0 (page 0 ends at 808).
    expect(visibleRange(l, 810, 100)).toEqual({ first: 1, last: 1 });
  });

  it('is empty for an empty book', () => {
    expect(visibleRange(computeLayout([], opts), 0, 500)).toEqual({ first: 0, last: -1 });
  });

  it('expands by one page each side, clamped', () => {
    expect(expandRange({ first: 0, last: 0 }, 1, 10)).toEqual({ first: 0, last: 1 });
    expect(expandRange({ first: 5, last: 6 }, 1, 10)).toEqual({ first: 4, last: 7 });
    expect(expandRange({ first: 9, last: 9 }, 1, 10)).toEqual({ first: 8, last: 9 });
  });

  it('matches a brute-force scan for random books and viewports', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(fc.integer({ min: 100, max: 1500 }), fc.integer({ min: 100, max: 2000 })),
          {
            minLength: 1,
            maxLength: 60,
          },
        ),
        fc.double({ min: 0.25, max: 4, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.integer({ min: 1, max: 3000 }),
        (sizes, zoom, at, vh) => {
          const lay = computeLayout(sizes as PageSize[], { zoom, gap: 10, padding: 20 });
          const top = at * lay.totalHeight;
          const r = visibleRange(lay, top, vh);
          const hits = [...lay.tops.keys()].filter(
            (i) => lay.tops[i]! < top + vh && lay.tops[i]! + lay.heights[i]! > top,
          );
          if (hits.length === 0) {
            // Only gaps/padding visible: the range is the nearest page, never more than one.
            expect(r.last - r.first).toBeLessThanOrEqual(1);
          } else {
            expect(r).toEqual({ first: hits[0], last: hits.at(-1) });
          }
        },
      ),
    );
  });
});

describe('positions (restore, zoom anchoring)', () => {
  it('round-trips a scroll position through a position', () => {
    const l = computeLayout(book(10), opts);
    for (const y of [0, 16, 400, 1234.5, 5000]) {
      expect(scrollTopFor(l, positionAt(l, y))).toBeCloseTo(y, 6);
    }
  });

  it('restores the same place at another zoom', () => {
    const a = computeLayout(book(10), { ...opts, zoom: 1 });
    const b = computeLayout(book(10), { ...opts, zoom: 2 });
    const pos = positionAt(a, a.tops[3]! + a.heights[3]! * 0.25);
    expect(pos.page).toBe(3);
    expect(pos.pageOffset).toBeCloseTo(0.25);
    expect(scrollTopFor(b, pos)).toBeCloseTo(b.tops[3]! + b.heights[3]! * 0.25);
  });

  it('anchors to the next page when the top is in a gap', () => {
    const l = computeLayout(book(3), opts);
    const pos = positionAt(l, l.tops[1]! - 4);
    expect(pos.page).toBe(1);
    expect(pos.pageOffset).toBeLessThan(0);
  });

  it('clamps out-of-range positions (e.g. a book that lost pages)', () => {
    const l = computeLayout(book(3), opts);
    expect(scrollTopFor(l, { page: 99, pageOffset: 0 })).toBe(l.tops[2]);
    expect(scrollTopFor(l, { page: -5, pageOffset: -10 })).toBe(0);
  });

  it('keeps the point under the pointer fixed while zooming', () => {
    const a = computeLayout(book(10), { ...opts, zoom: 1 });
    const b = computeLayout(book(10), { ...opts, zoom: 1.5 });
    const scrollA = 2000;
    const anchorY = 300;
    const pointA = positionAt(a, scrollA + anchorY);
    const scrollB = scrollTopForZoom(a, b, scrollA, anchorY);
    const pointB = positionAt(b, scrollB + anchorY);
    expect(pointB.page).toBe(pointA.page);
    expect(pointB.pageOffset).toBeCloseTo(pointA.pageOffset, 6);
  });
});

describe('fit zooms', () => {
  it('fits the most common width, not a fold-out plate', () => {
    const sizes: PageSize[] = [...book(9), [1224, 792]];
    expect(fitWidthZoom(sizes, 918)).toBeCloseTo(1.5);
  });

  it('fits a whole page', () => {
    expect(fitPageZoom(book(3), 2000, 396)).toBeCloseTo(0.5);
    expect(fitPageZoom(book(3), 306, 2000)).toBeCloseTo(0.5);
  });

  it('falls back to 1 for degenerate input', () => {
    expect(fitWidthZoom([], 800)).toBe(1);
    expect(fitWidthZoom(book(1), 0)).toBe(1);
  });
});
