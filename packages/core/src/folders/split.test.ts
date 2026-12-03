import { describe, expect, it } from 'vitest';
import {
  chooseFolderSplit,
  clampSplitRatio,
  parseFolderSplit,
  SPLIT_MAX_RATIO,
  SPLIT_MIN_RATIO,
  splitRatioAt,
} from './split.ts';

describe('clampSplitRatio', () => {
  it('keeps both panes usable', () => {
    expect(clampSplitRatio(0.5)).toBe(0.5);
    expect(clampSplitRatio(0)).toBe(SPLIT_MIN_RATIO);
    expect(clampSplitRatio(1)).toBe(SPLIT_MAX_RATIO);
  });
  it('treats nonsense as an even split', () => {
    expect(clampSplitRatio(Number.NaN)).toBe(0.5);
    expect(clampSplitRatio(Infinity)).toBe(0.5);
  });
});

describe('splitRatioAt', () => {
  it('is the pointer position along the container', () => {
    expect(splitRatioAt(400, 100, 1000)).toBeCloseTo(0.3);
    expect(splitRatioAt(2000, 0, 1000)).toBe(SPLIT_MAX_RATIO);
  });
  it('an empty container gives an even split', () => {
    expect(splitRatioAt(10, 0, 0)).toBe(0.5);
  });
});

describe('parseFolderSplit', () => {
  it('accepts a valid layout, clamping the ratio', () => {
    expect(parseFolderSplit({ bookId: 'b', notebookId: 'n', ratio: 0.95 })).toEqual({
      bookId: 'b',
      notebookId: 'n',
      ratio: SPLIT_MAX_RATIO,
    });
    expect(parseFolderSplit({ bookId: 'b', notebookId: 'n' })?.ratio).toBe(0.5);
  });
  it('rejects anything else', () => {
    for (const v of [null, 3, 'x', {}, { bookId: 'b' }, { bookId: '', notebookId: 'n' }]) {
      expect(parseFolderSplit(v)).toBeNull();
    }
  });
});

describe('chooseFolderSplit', () => {
  it('reopens the last split while its items are in the folder', () => {
    const last = { bookId: 'b2', notebookId: 'n2', ratio: 0.6 };
    expect(chooseFolderSplit(['b1', 'b2'], ['n1', 'n2'], last)).toEqual(last);
  });
  it('falls back to the first book or notebook for an item that left', () => {
    const last = { bookId: 'gone', notebookId: 'n2', ratio: 0.4 };
    expect(chooseFolderSplit(['b1'], ['n1', 'n2'], last)).toEqual({
      bookId: 'b1',
      notebookId: 'n2',
      ratio: 0.4,
    });
    expect(chooseFolderSplit(['b1'], ['n1'], undefined)).toEqual({
      bookId: 'b1',
      notebookId: 'n1',
      ratio: 0.5,
    });
  });
  it('needs a book and a notebook', () => {
    expect(chooseFolderSplit([], ['n1'], null)).toBeNull();
    expect(chooseFolderSplit(['b1'], [], null)).toBeNull();
  });
});
