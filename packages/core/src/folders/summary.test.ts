import { describe, expect, it } from 'vitest';
import { folderSummary } from './summary.ts';

describe('folderSummary', () => {
  it('counts what a folder holds, books first, singular and plural', () => {
    expect(folderSummary([])).toBe('Empty');
    expect(folderSummary(['book'])).toBe('1 book');
    expect(folderSummary(['book', 'book', 'image', 'notebook', 'file', 'file'])).toBe(
      '2 books · 1 notebook · 1 image · 2 files',
    );
    expect(folderSummary(['image', 'image'])).toBe('2 images');
  });
});
