import { describe, expect, it } from 'vitest';
import type { Line } from './lines.ts';
import {
  applyStyle,
  detectLabels,
  estimateTextBlock,
  findLabelCandidates,
  learnStyle,
  type LabelCandidate,
} from './labels.ts';

/** A line from segments `[text, x0, x1]`, at baseline `base`. */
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

/** A page of justified prose (72..540) with extra lines mixed in. */
const prose = (n: number, from = 100) =>
  Array.from({ length: n }, (_, i) => line(from + i * 14, ['lorem ipsum dolor sit amet', 72, 540]));

describe('estimateTextBlock', () => {
  it('takes the most common edges of long lines', () => {
    const lines = [
      ...prose(10),
      line(400, ['short last line', 72, 300]),
      line(420, ['indented', 90, 540]),
    ];
    expect(estimateTextBlock(lines)).toEqual({ left: 72, right: 540 });
  });

  it('is null for pages with too little prose', () => {
    expect(estimateTextBlock([line(100, ['Chapter 4', 72, 200])])).toBeNull();
    expect(estimateTextBlock([])).toBeNull();
  });
});

describe('findLabelCandidates', () => {
  const block = { left: 72, right: 540 };

  it('finds right and left labels set apart from their equation', () => {
    const c = findLabelCandidates(
      3,
      [
        line(200, ['τ = J F', 220, 330], ['(4.43)', 508, 540]),
        line(260, ['(A.1)', 72, 100], ['x = y', 220, 300]),
      ],
      block,
    );
    expect(c.map((x) => [x.text, x.side, x.kind, x.depth])).toEqual([
      ['(4.43)', 'right', 'clean', 1],
      ['(A.1)', 'left', 'clean', 1],
    ]);
    expect(c[0]!.box).toEqual([508, 190, 540, 202.5]);
  });

  it('accepts a label alone on its line (beside a tall matrix)', () => {
    expect(findLabelCandidates(0, [line(200, ['(2.7)', 510, 540])], block)).toHaveLength(1);
  });

  it('ignores distractors: years, items, figure and section numbers, mid-line references', () => {
    const c = findLabelCandidates(
      0,
      [
        line(100, ['see Smith', 72, 300], ['(1998)', 505, 540]),
        line(120, ['(a)', 72, 90], ['first item', 100, 300]),
        line(140, ['as in Fig. 3.6 and', 72, 540]),
        line(160, ['using (3.6) we get', 72, 540]),
        line(180, ['Section 3.6', 72, 200]),
      ],
      block,
    );
    // "(1998)" looks like a garbled label (digits) and is kept for the style filter to judge.
    expect(c.map((x) => [x.text, x.kind])).toEqual([['(1998)', 'garbled']]);
  });

  it('keeps OCR-garbled readings as garbled candidates', () => {
    const c = findLabelCandidates(
      0,
      [
        line(100, ['x = 1', 200, 260], ['243', 514, 540]),
        line(130, ['y = 2', 200, 260], ['2.44', 514, 540]),
      ],
      block,
    );
    expect(c.map((x) => [x.text, x.kind])).toEqual([
      ['243', 'garbled'],
      ['2.44', 'garbled'],
    ]);
  });
});

describe('style', () => {
  const cand = (
    side: 'left' | 'right',
    edge: number,
    kind: 'clean' | 'garbled' = 'clean',
    depth = 1,
  ): LabelCandidate => ({
    page: 0,
    side,
    text: kind === 'clean' ? '(1.1)' : '11',
    kind,
    box: side === 'right' ? [edge - 30, 0, edge, 10] : [edge, 0, edge + 30, 10],
    depth: kind === 'clean' ? depth : 0,
    // Block edges are 72 / 540 in these tests.
    edgeOffset: side === 'right' ? edge - 540 : edge - 72,
  });

  it('needs enough clean labels before trusting a style', () => {
    expect(learnStyle(Array.from({ length: 7 }, () => cand('right', 540)))).toBeNull();
  });

  it('learns the dominant side, column and depth', () => {
    const s = learnStyle([
      ...Array.from({ length: 10 }, () => cand('right', 540)),
      cand('left', 72),
    ]);
    expect(s).toMatchObject({ side: 'right', column: 0, depth: 1, samples: 10 });
  });

  it('drops off-style candidates; garbled ones must sit in the label column', () => {
    const style = { side: 'right' as const, column: 0, depth: 1, samples: 10 };
    const kept = applyStyle(
      [
        cand('left', 72),
        cand('right', 540, 'clean', 2),
        cand('right', 538, 'garbled'),
        cand('right', 480, 'garbled'),
        cand('right', 540),
      ],
      style,
    );
    expect(kept.map((k) => [k.side, k.kind, k.box[2]])).toEqual([
      ['right', 'garbled', 538],
      ['right', 'clean', 540],
    ]);
  });

  it('without a style, only clean candidates count', () => {
    expect(applyStyle([cand('right', 540), cand('right', 540, 'garbled')], null)).toHaveLength(1);
  });
});

describe('detectLabels', () => {
  it('names clean and garbled labels across pages, dropping what does not fit', () => {
    const pageLines = (labels: string[]) => [
      ...prose(8),
      ...labels.map((l, i) => line(300 + i * 40, ['x = y', 220, 300], [l, 510, 540])),
    ];
    const { labels, style } = detectLabels([
      { page: 0, lines: pageLines(['(2.1)', '(2.2)', '(2.3)', '(2.4)']) },
      { page: 1, lines: pageLines(['(2.5)', '206', '(2.7)', '(1998)']) },
      { page: 2, lines: pageLines(['(2.8)', '2.9', '(2.10)', '(2.11)']) },
    ]);
    expect(style).toMatchObject({ side: 'right', depth: 1 });
    expect(labels.map((l) => `${l.label}:${l.source}`)).toEqual([
      '2.1:text',
      '2.2:text',
      '2.3:text',
      '2.4:text',
      '2.5:text',
      '2.6:garbled',
      '2.7:text',
      '2.8:text',
      '2.9:garbled',
      '2.10:text',
      '2.11:text',
    ]);
    expect(labels.every((l) => l.side === 'right')).toBe(true);
  });
});
