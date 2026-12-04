import { describe, expect, it } from 'vitest';
import type { PageSize } from '../model/records.ts';
import {
  computeLayout,
  fitWidthZoom,
  positionAt,
  rowLength,
  rowOf,
  scrollTopFor,
  visibleRange,
  turnTarget,
  wholeRows,
} from './page-layout.ts';

const A: PageSize = [600, 800];
const book = (n: number): PageSize[] => Array.from({ length: n }, () => A);
const opts = { zoom: 0.5, gap: 10, padding: 20 } as const;

describe('rows', () => {
  it('pairs pages; with a cover the first is alone', () => {
    expect([0, 2, 4].map((i) => rowLength(i, 5, 'spread'))).toEqual([2, 2, 1]);
    expect([0, 1, 3].map((i) => rowLength(i, 4, 'spread-cover'))).toEqual([1, 2, 1]);
    expect(rowLength(3, 9, 'none')).toBe(1);
  });
});

describe('computeLayout with spreads', () => {
  it('puts each pair on one row, centered on the fold', () => {
    const l = computeLayout(book(5), { ...opts, spread: 'spread' });
    expect([...l.tops]).toEqual([20, 20, 430, 430, 840]);
    expect([...l.rowStart]).toEqual([0, 0, 2, 2, 4]);
    expect([...l.xs]).toEqual([-305, 5, -305, 5, -150]);
    expect(l.maxWidth).toBe(610);
    expect(l.totalHeight).toBe(20 + 3 * 400 + 2 * 10 + 20);
  });

  it('a cover row comes first with spread-cover', () => {
    const l = computeLayout(book(4), { ...opts, spread: 'spread-cover' });
    expect([...l.rowStart]).toEqual([0, 1, 1, 3]);
    expect([...l.tops]).toEqual([20, 430, 430, 840]);
    expect(l.xs[0]).toBe(-150);
  });

  it('a row is as tall as its tallest page, top-aligned', () => {
    const l = computeLayout([A, [600, 1000]], { ...opts, spread: 'spread' });
    expect([...l.rowHeights]).toEqual([500, 500]);
    expect([...l.heights]).toEqual([400, 500]);
  });

  it('no spread: one centered page per row, as before', () => {
    const l = computeLayout(book(3), opts);
    expect([...l.rowStart]).toEqual([0, 1, 2]);
    expect([...l.xs]).toEqual([-150, -150, -150]);
    expect([...l.tops]).toEqual([20, 430, 840]);
  });
});

describe('navigation with spreads', () => {
  const l = computeLayout(book(6), { ...opts, spread: 'spread' });
  it('visible pages include the whole first row', () => {
    expect(visibleRange(l, 100, 200)).toEqual({ first: 0, last: 1 });
    expect(visibleRange(l, 425, 100)).toEqual({ first: 2, last: 3 }); // in the gap: next row
    expect(visibleRange(l, 300, 300)).toEqual({ first: 0, last: 3 });
  });
  it('the place is the row (its first page); any page of a row scrolls there', () => {
    expect(positionAt(l, 220)).toMatchObject({ page: 0, pageOffset: 0.5 });
    expect(scrollTopFor(l, { page: 3, pageOffset: 0 })).toBe(430);
    expect(rowOf(l, 3)).toBe(2);
  });
  it('a place survives switching spreads on and off (same page)', () => {
    const single = computeLayout(book(6), opts);
    const pos = positionAt(single, scrollTopFor(single, { page: 3, pageOffset: 0 }));
    expect(pos.page).toBe(3);
    expect(positionAt(l, scrollTopFor(l, pos)).page).toBe(2); // page 3 is on row 2–3
  });
});

describe('wholeRows', () => {
  it('grows a range to whole rows', () => {
    const l = computeLayout(book(6), { ...opts, spread: 'spread-cover' }); // [0] [1 2] [3 4] [5]
    expect(wholeRows(l, { first: 2, last: 3 })).toEqual({ first: 1, last: 4 });
    expect(wholeRows(l, { first: 0, last: 1 })).toEqual({ first: 0, last: 2 });
    expect(wholeRows(l, { first: 5, last: 5 })).toEqual({ first: 5, last: 5 });
    expect(wholeRows(l, { first: 0, last: -1 })).toEqual({ first: 0, last: -1 });
  });
  it('changes nothing without spreads', () => {
    const l = computeLayout(book(4), opts);
    expect(wholeRows(l, { first: 1, last: 2 })).toEqual({ first: 1, last: 2 });
  });
});

describe('fitWidthZoom with spreads', () => {
  it('two pages and the gap fit the width', () => {
    expect(fitWidthZoom(book(4), 1210, { across: 2, gap: 10 })).toBe(1);
    expect(fitWidthZoom(book(4), 600)).toBe(1);
  });
});

describe('turnTarget', () => {
  it('turns a row at a time, a spread as one', () => {
    const l = computeLayout(book(6), { ...opts, spread: 'spread-cover' }); // [0] [1 2] [3 4] [5]
    expect(turnTarget(l, 0, 1)).toBe(1);
    expect(turnTarget(l, 2, 1)).toBe(3);
    expect(turnTarget(l, 4, -1)).toBe(1);
    expect(turnTarget(l, 1, -1)).toBe(0);
  });
  it('stops at the ends', () => {
    const l = computeLayout(book(3), opts);
    expect(turnTarget(l, 2, 1)).toBeNull();
    expect(turnTarget(l, 0, -1)).toBeNull();
    expect(turnTarget(computeLayout([], opts), 0, 1)).toBeNull();
  });
});
