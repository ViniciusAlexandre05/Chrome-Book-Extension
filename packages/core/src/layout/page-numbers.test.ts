import { describe, expect, it } from 'vitest';
import {
  NO_NUMBERING,
  detectFirstPrintedPage,
  marginNumbers,
  pageNumberText,
  printedPage,
  usefulLabels,
  type PageNumbering,
} from './page-numbers.ts';

describe('printedPage', () => {
  it('uses the PDF page labels when there are any', () => {
    const n: PageNumbering = { labels: ['i', 'ii', '1', '2'], firstPrintedPage: null };
    expect(printedPage(0, n)).toBe('i');
    expect(printedPage(3, n)).toBe('2');
  });

  it('uses the offset when there are no labels', () => {
    const n: PageNumbering = { labels: null, firstPrintedPage: 14 }; // printed 1 = index 14
    expect(printedPage(14, n)).toBe('1');
    expect(printedPage(87, n)).toBe('74');
  });

  it('is null before printed page 1, past the labels, or without numbering', () => {
    expect(printedPage(3, { labels: null, firstPrintedPage: 14 })).toBeNull();
    expect(printedPage(9, { labels: ['1'], firstPrintedPage: null })).toBeNull();
    expect(printedPage(5, NO_NUMBERING)).toBeNull();
  });

  it('prefers a manual first page over the labels (the user knows best)', () => {
    const n: PageNumbering = { labels: ['a', 'b', 'c'], firstPrintedPage: 1, manual: true };
    expect(printedPage(2, n)).toBe('2');
  });
});

describe('pageNumberText', () => {
  it('reads "p. 74" for printed pages and "PDF p. 4" otherwise', () => {
    expect(pageNumberText(87, { labels: null, firstPrintedPage: 14 })).toBe('p. 74');
    expect(pageNumberText(3, { labels: null, firstPrintedPage: 14 })).toBe('PDF p. 4');
    expect(pageNumberText(3, NO_NUMBERING)).toBe('p. 4');
  });
});

describe('usefulLabels', () => {
  it('drops labels that are just the PDF index (nothing to align)', () => {
    expect(usefulLabels(['1', '2', '3'])).toBeNull();
    expect(usefulLabels(null)).toBeNull();
    expect(usefulLabels([])).toBeNull();
  });

  it('keeps real labels', () => {
    expect(usefulLabels(['i', 'ii', '1'])).toEqual(['i', 'ii', '1']);
    expect(usefulLabels(['5', '6', '7'])).toEqual(['5', '6', '7']);
  });
});

describe('marginNumbers', () => {
  const H = 800;
  it('finds standalone numbers in the top or bottom margin only', () => {
    expect(
      marginNumbers(
        [
          { str: '74', y: 30 }, // bottom margin (PDF y grows upwards)
          { str: '75', y: 400 }, // body text: ignored
          { str: '(3.6)', y: 20 }, // not a bare number
          { str: '12', y: 780 }, // top margin
          { str: '2024', y: 20 }, // too long to be a page (> 4 digits is excluded; 2024 is ok)
          { str: '12345', y: 20 },
        ],
        H,
      ),
    ).toEqual([74, 12, 2024]);
  });

  it('accepts numbers padded with spaces or running heads split off', () => {
    expect(marginNumbers([{ str: ' 9 ', y: 15 }], H)).toEqual([9]);
  });
});

describe('detectFirstPrintedPage', () => {
  it('votes the offset across sampled pages', () => {
    const samples = [20, 40, 60, 80, 100].map((page) => ({
      page,
      numbers: [page - 13, 3], // printed = index − 13 (+ a stray "3" in a header)
    }));
    expect(detectFirstPrintedPage(samples)).toBe(14);
  });

  it('tolerates OCR noise and pages without a number', () => {
    const samples = [
      { page: 20, numbers: [7] },
      { page: 40, numbers: [] },
      { page: 60, numbers: [47] },
      { page: 80, numbers: [61] }, // misread
      { page: 100, numbers: [87] },
    ];
    expect(detectFirstPrintedPage(samples)).toBe(14);
  });

  it('gives up without enough agreement', () => {
    expect(detectFirstPrintedPage([{ page: 10, numbers: [3] }])).toBeNull();
    expect(
      detectFirstPrintedPage([
        { page: 10, numbers: [1] },
        { page: 20, numbers: [2] },
        { page: 30, numbers: [99] },
      ]),
    ).toBeNull();
  });

  it('ignores a plain 1:1 numbering (nothing to align, labels would say the same)', () => {
    const samples = [10, 20, 30, 40].map((page) => ({ page, numbers: [page + 1] }));
    expect(detectFirstPrintedPage(samples)).toBe(0);
  });
});
