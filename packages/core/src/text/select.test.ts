import { describe, expect, it } from 'vitest';
import { buildLines, type TextRun } from '../equations/lines.ts';
import { caretAt, selectionRects, selectionText } from './select.ts';

/**
 * A run 5 points per character. Characters inside a run are placed by typical glyph width, so
 * "rotation" spans about x 123–164 on the first line.
 */
const run = (text: string, x0: number, base: number, height = 10): TextRun => ({
  text,
  x0,
  x1: x0 + text.length * 5,
  base,
  height,
});

// Two lines of one paragraph (the first hyphenated), then a paragraph break, then a third line.
const lines = buildLines([
  run('The rotation is a', 100, 100),
  run('trans-', 190, 100),
  run('formation of space.', 100, 112),
  run('Next paragraph here.', 100, 150),
]);

describe('copy text selection (T2.8.5)', () => {
  it('builds the lines the tests expect', () => {
    expect(lines.map((l) => l.text)).toEqual([
      'The rotation is a trans-',
      'formation of space.',
      'Next paragraph here.',
    ]);
  });

  it('a drag inside one line selects the characters between the two points', () => {
    const a = caretAt(lines, 122, 97);
    const b = caretAt(lines, 164, 97);
    expect(a).toEqual({ line: 0, char: 4 });
    expect(selectionText(lines, a!, b!)).toBe('rotation');
  });

  it('a drag backwards selects the same text', () => {
    const a = caretAt(lines, 164, 97)!;
    const b = caretAt(lines, 122, 97)!;
    expect(selectionText(lines, a, b)).toBe('rotation');
  });

  it('across lines: a paragraph joins with spaces and rejoins hyphenated words', () => {
    const a = caretAt(lines, 100, 95)!;
    const b = caretAt(lines, 1000, 108)!; // past the end of line 2
    expect(selectionText(lines, a, b)).toBe('The rotation is a transformation of space.');
  });

  it('a paragraph gap becomes a line break', () => {
    const a = caretAt(lines, 100, 108)!;
    const b = caretAt(lines, 1000, 146)!;
    expect(selectionText(lines, a, b)).toBe('formation of space.\nNext paragraph here.');
  });

  it('points between or outside lines snap to the nearest line', () => {
    expect(caretAt(lines, 0, 0)).toEqual({ line: 0, char: 0 });
    expect(caretAt(lines, 5000, 9999)).toEqual({ line: 2, char: 'Next paragraph here.'.length });
  });

  it('no text on the page: no caret; an empty drag: no text', () => {
    expect(caretAt([], 10, 10)).toBeNull();
    const a = caretAt(lines, 122, 97)!;
    expect(selectionText(lines, a, a)).toBe('');
    expect(selectionRects(lines, a, a)).toEqual([]);
  });

  it('highlight boxes: one per selected line part', () => {
    const a = caretAt(lines, 122, 97)!;
    const b = caretAt(lines, 150, 108)!;
    const rects = selectionRects(lines, a, b);
    expect(rects).toHaveLength(2);
    expect(rects[0]?.[0]).toBeCloseTo(123.2, 0);
    expect(rects[0]?.[2]).toBeCloseTo(220, 0); // to the end of line 1
    expect(rects[1]?.[0]).toBeCloseTo(100, 0);
    expect(rects[1]?.[2]).toBeGreaterThan(140);
    expect(rects[1]?.[2]).toBeLessThan(160);
  });
});
