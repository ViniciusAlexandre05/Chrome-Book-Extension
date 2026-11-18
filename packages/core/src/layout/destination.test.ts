import { describe, expect, it } from 'vitest';
import { destinationOffset, destinationPosition, type PageView } from './destination.ts';

const LETTER: PageView = [0, 0, 612, 792];

describe('destinationOffset', () => {
  it('XYZ lands at its top coordinate, a little above (8 pt)', () => {
    // top = 792 − 72 → 72 pt from the top edge, minus 8 pt of breathing room.
    expect(destinationOffset('XYZ', [null, 720, null], LETTER)).toBeCloseTo(64 / 792);
  });

  it('FitH / FitBH use their top, FitR its top edge', () => {
    expect(destinationOffset('FitH', [396], LETTER)).toBeCloseTo((396 - 8) / 792);
    expect(destinationOffset('FitBH', [396], LETTER)).toBeCloseTo((396 - 8) / 792);
    expect(destinationOffset('FitR', [0, 100, 300, 500], LETTER)).toBeCloseTo((292 - 8) / 792);
  });

  it('whole-page fits, null coordinates and unknown kinds go to the top', () => {
    for (const [kind, args] of [
      ['Fit', []],
      ['FitB', []],
      ['FitV', [100]],
      ['XYZ', [null, null, null]],
      ['Bogus', [1, 2, 3]],
    ] as const) {
      expect(destinationOffset(kind, args, LETTER)).toBe(0);
    }
  });

  it('respects a view box that does not start at 0 (cropped pages)', () => {
    const cropped: PageView = [0, 100, 612, 892];
    expect(destinationOffset('XYZ', [null, 820, null], cropped)).toBeCloseTo(64 / 792);
  });

  it('clamps targets outside the page and survives a degenerate box', () => {
    expect(destinationOffset('XYZ', [null, 5000, null], LETTER)).toBe(0);
    expect(destinationOffset('XYZ', [null, -50, null], LETTER)).toBe(1);
    expect(destinationOffset('XYZ', [null, 100, null], [0, 0, 0, 0])).toBe(0);
    expect(destinationOffset('XYZ', [null, Number.NaN, null], LETTER)).toBe(0);
  });
});

describe('destinationPosition', () => {
  it('pairs the page with the offset', () => {
    expect(destinationPosition(41, 'Fit', [], LETTER)).toEqual({ page: 41, pageOffset: 0 });
  });
});
