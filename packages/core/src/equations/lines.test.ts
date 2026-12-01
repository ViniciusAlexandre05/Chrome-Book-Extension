import { describe, expect, it } from 'vitest';
import { buildLines, textRuns, viewportTextItems, type TextRun } from './lines.ts';

/** A run at baseline `base`, 10 pt font, `width` wide (default: 5 pt per character). */
const run = (
  text: string,
  x0: number,
  base: number,
  width = text.length * 5,
  height = 10,
): TextRun => ({
  text,
  x0,
  x1: x0 + width,
  base,
  height,
});

describe('buildLines', () => {
  it('joins a label split into ( 4.43 ) without spaces', () => {
    const lines = buildLines([run(')', 440, 100), run('(', 410, 100), run('4.43', 415, 100, 25)]);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.segments.map((s) => s.text)).toEqual(['(4.43)']);
    expect(lines[0]!.segments[0]!.runCount).toBe(3);
  });

  it('puts a space at word gaps only', () => {
    const lines = buildLines([
      run('Using', 72, 100),
      run('the', 100, 100),
      run('Jacobian', 120, 100),
    ]);
    expect(lines[0]!.text).toBe('Using the Jacobian');
    // Kerning-sized gaps (OCR pieces of one word) join without a space.
    expect(buildLines([run('Jaco', 72, 100), run('bian', 92.5, 100)])[0]!.text).toBe('Jacobian');
  });

  it('splits an equation and its right-aligned label into two segments', () => {
    const lines = buildLines([
      run('τ = Jᵀ F', 200, 300, 80),
      run('(', 470, 300, 4),
      run('5.12', 474, 300, 20),
      run(')', 494, 300, 4),
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.segments.map((s) => s.text)).toEqual(['τ = Jᵀ F', '(5.12)']);
    expect(lines[0]!.segments[1]!.x0).toBe(470);
    expect(lines[0]!.x1).toBe(498);
  });

  it('keeps baselines within 0.3 × font height on one line, superscripts separate', () => {
    const lines = buildLines([
      run('x', 100, 200),
      run('2', 106, 196, 4, 7), // superscript, 4 pt up (> 0.3 × 10)
      run('+ y', 112, 201), // OCR baseline jitter of 1 pt
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.text).toBe('2');
    expect(lines[1]!.text).toBe('x + y');
  });

  it('orders lines top to bottom and reports their box', () => {
    const lines = buildLines([run('second', 72, 130), run('first', 72, 100)]);
    expect(lines.map((l) => l.text)).toEqual(['first', 'second']);
    expect(lines[0]).toMatchObject({ base: 100, top: 90, x0: 72, height: 10 });
  });

  it('is empty for no runs', () => {
    expect(buildLines([])).toEqual([]);
  });
});

describe('textRuns', () => {
  it('converts PDF.js items to top-left runs and drops empty or rotated ones', () => {
    const runs = textRuns(
      [
        { str: '(4.43)', transform: [10, 0, 0, 10, 400, 692], width: 30, height: 10 },
        { str: '   ', transform: [10, 0, 0, 10, 430, 692], width: 5, height: 10 },
        { str: 'vertical', transform: [0, 10, -10, 0, 20, 300], width: 40, height: 10 },
        { str: '  a   b ', transform: [9, 0, 0, 9, 72, 600], width: 20, height: 0 },
      ],
      792,
    );
    expect(runs).toEqual([
      { text: '(4.43)', x0: 400, x1: 430, base: 100, height: 10 },
      // Height falls back to the matrix scale; internal whitespace is collapsed.
      { text: 'a b', x0: 72, x1: 92, base: 192, height: 9 },
    ]);
  });
});

describe('viewportTextItems (T2.2.9)', () => {
  const item = (transform: number[]) => ({ str: '(3.6)', transform, width: 20, height: 10 });

  it('subtracts the page box origin (a CropBox that does not start at 0, 0)', () => {
    // view [36, 48, 648, 840]: PDF.js viewport transform at scale 1.
    const vp = { transform: [1, 0, 0, -1, -36, 840], height: 792 };
    const [moved] = textRuns(viewportTextItems([item([10, 0, 0, 10, 136, 740])], vp), vp.height);
    expect(moved?.x0).toBe(100); // 136 − 36
    expect(moved?.base).toBe(100); // 840 − 740, from the top of the box
    expect(moved?.x1).toBe(120);
  });

  it('is the identity for a plain page box', () => {
    const vp = { transform: [1, 0, 0, -1, 0, 792], height: 792 };
    const it0 = item([10, 0, 0, 10, 72, 700]);
    expect(viewportTextItems([it0], vp)[0]?.transform).toEqual([10, 0, 0, 10, 72, 700]);
  });

  it('a rotated page: text that reads horizontally on screen becomes upright runs', () => {
    // view [0, 0, 600, 800] with /Rotate 90: shown 800 wide, 600 tall.
    const vp = { transform: [0, 1, 1, 0, 0, 0], height: 600 };
    const [r] = textRuns(viewportTextItems([item([0, 10, -10, 0, 300, 50])], vp), vp.height);
    expect(r?.x0).toBe(50);
    expect(r?.base).toBe(300);
    expect(r?.height).toBe(10);
  });

  it('text that runs vertically on screen is still skipped by textRuns', () => {
    const vp = { transform: [1, 0, 0, -1, 0, 792], height: 792 };
    expect(textRuns(viewportTextItems([item([0, 10, -10, 0, 50, 50])], vp), 792)).toEqual([]);
  });
});
