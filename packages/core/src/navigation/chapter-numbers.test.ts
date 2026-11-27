import { describe, expect, it } from 'vitest';
import { numberChapters, type OutlineTitles } from './chapter-numbers.ts';

const flat = (...titles: string[]): OutlineTitles[] =>
  titles.map((title) => ({ title, items: [] }));

describe('numberChapters', () => {
  it('numbers chapters in order', () => {
    expect(
      numberChapters(flat('Introduction', 'Statistical Learning', 'Linear Regression')),
    ).toEqual([
      { number: 1, items: [] },
      { number: 2, items: [] },
      { number: 3, items: [] },
    ]);
  });

  it('skips front and back matter, keeps counting across them', () => {
    const out = numberChapters(
      flat(
        'Cover',
        'Preface',
        'Contents',
        'Introduction',
        'Statistical Learning',
        'Appendix A',
        'Bibliography',
        'Index',
      ),
    );
    expect(out.map((n) => n.number)).toEqual([null, null, null, 1, 2, null, null, null]);
  });

  it('leaves titles that already carry a number alone, and follows them', () => {
    const out = numberChapters(
      flat('1 Introduction', 'Chapter 2: Learning', '3. Regression', 'Classification'),
    );
    expect(out.map((n) => n.number)).toEqual([null, null, null, 4]);
  });

  it('numbers chapters inside parts, continuously', () => {
    const out = numberChapters([
      { title: 'Preface', items: [] },
      { title: 'Part I Foundations', items: flat('Introduction', 'Probability') },
      { title: 'Part II Models', items: flat('Regression') },
    ]);
    expect(out[1]).toEqual({
      number: null,
      items: [
        { number: 1, items: [] },
        { number: 2, items: [] },
      ],
    });
    expect(out[2]?.items[0]?.number).toBe(3);
  });

  it('matches front matter case-insensitively, with accents and trailing punctuation', () => {
    const out = numberChapters(
      flat('PREFACE.', 'Acknowledgements', 'Sumário', 'Prefácio', 'Introduction'),
    );
    expect(out.map((n) => n.number)).toEqual([null, null, null, null, 1]);
  });

  it('does not number a book whose outline is only sections (no chapter-like top level)', () => {
    expect(numberChapters([])).toEqual([]);
  });
});
