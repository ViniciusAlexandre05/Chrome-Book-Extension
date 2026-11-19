import { describe, expect, it } from 'vitest';
import type { Rect } from '../model/records.ts';
import { equationBox, lineOfLabel } from './bbox.ts';
import type { Line } from './lines.ts';

function line(base: number, ...segs: [string, number, number][]): Line {
  const segments = segs.map(([text, x0, x1]) => ({ text, x0, x1, runCount: 1 }));
  return {
    text: segments.map((s) => s.text).join(' '),
    base,
    x0: Math.min(...segs.map((s) => s[1])),
    x1: Math.max(...segs.map((s) => s[2])),
    top: base - 10,
    bottom: base + 2.5,
    height: 10,
    segments,
  };
}
const block = { left: 72, right: 540 };
const prose = (base: number) => line(base, ['some prose text that fills the line', 72, 540]);

describe('equationBox', () => {
  it('a one-line equation: its line plus the label, stopped by prose around it', () => {
    const label: Rect = [508, 190, 540, 202.5];
    const lines = [prose(170), line(200, ['x = J F', 220, 330], ['(4.1)', 508, 540]), prose(230)];
    expect(equationBox(lines, 1, label, block, new Set([1]))).toEqual([220, 190, 540, 202.5]);
  });

  it('a multi-line equation with the label on its middle line', () => {
    const label: Rect = [508, 202, 540, 214.5];
    const lines = [
      prose(170),
      line(198, ['a = b + c', 230, 330]),
      line(212, ['[ 1 0 ]', 200, 300], ['(4.2)', 508, 540]),
      line(226, ['d = e', 240, 300]),
      prose(256),
    ];
    expect(equationBox(lines, 2, label, block, new Set([2]))).toEqual([200, 188, 540, 228.5]);
  });

  it('stops at the line of another label and at large gaps', () => {
    const l1: Rect = [508, 190, 540, 202.5];
    const lines = [
      line(200, ['x = 1', 220, 260], ['(4.3)', 508, 540]),
      line(214, ['y = 2', 220, 260], ['(4.4)', 508, 540]),
      line(260, ['z = 3', 220, 260]), // 30+ pt below: another block
    ];
    expect(equationBox(lines, 0, l1, block, new Set([0, 1]))).toEqual([220, 190, 540, 202.5]);
    const l2: Rect = [508, 204, 540, 216.5];
    expect(equationBox(lines, 1, l2, block, new Set([0, 1]))).toEqual([220, 204, 540, 216.5]);
  });

  it('works with left labels (the label line starts at the margin but is not prose)', () => {
    const label: Rect = [72, 190, 100, 202.5];
    const lines = [
      prose(170),
      line(200, ['(A.1)', 72, 100], ['x = y', 220, 300]),
      line(214, ['+ z', 230, 260]),
      prose(240),
    ];
    expect(equationBox(lines, 1, label, block, new Set([1]))).toEqual([72, 190, 300, 216.5]);
  });
});

describe('lineOfLabel', () => {
  it('finds the line whose band holds the label', () => {
    const lines = [prose(170), line(200, ['x', 220, 230], ['(4.1)', 508, 540])];
    expect(lineOfLabel(lines, [508, 190, 540, 202.5])).toBe(1);
    expect(lineOfLabel(lines, [508, 400, 540, 412])).toBe(-1);
  });
});
