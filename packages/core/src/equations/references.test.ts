import { describe, expect, it } from 'vitest';
import type { Line } from './lines.ts';
import { findReferences, linkable } from './references.ts';

/** One line, one segment, exactly 5 pt per character from x = 100 (one piece per character). */
function line(text: string, base = 200): Line {
  const x1 = 100 + text.length * 5;
  const pieces = [...text].map((_, i) => ({
    from: i,
    to: i + 1,
    x0: 100 + i * 5,
    x1: 105 + i * 5,
  }));
  return {
    text,
    base,
    x0: 100,
    x1,
    top: base - 10,
    bottom: base + 2.5,
    height: 10,
    segments: [{ text, x0: 100, x1, runCount: text.length, pieces }],
  };
}
const refs = (text: string) =>
  findReferences(0, [line(text)]).map((r) => [r.text, r.form, r.labels.join('|')]);

describe('findReferences: forms', () => {
  it.each([
    ['Using (3.6) we get', '(3.6)', 'paren', '3.6'],
    ['from (3.6)–(3.8) it follows', '(3.6)–(3.8)', 'range', '3.6|3.8'],
    ['from (3.6)-(3.8) it follows', '(3.6)-(3.8)', 'range', '3.6|3.8'],
    ['by (3.6) and (3.7) we', '(3.6) and (3.7)', 'and', '3.6|3.7'],
    ['see Eq. 3.6 above', 'Eq. 3.6', 'eq', '3.6'],
    ['see Eq. (3.3) above', 'Eq. (3.3)', 'eq', '3.3'],
    ['see Eqs. (3.4) above', 'Eqs. (3.4)', 'eqs', '3.4'],
    ['see Eqs. (3.7)–(3.8) above', 'Eqs. (3.7)–(3.8)', 'eqs', '3.7|3.8'],
    ['Equation (3.5) gives', 'Equation (3.5)', 'equation', '3.5'],
    ['appendix (A.1) and (4.3a)', '(A.1) and (4.3a)', 'and', 'A.1|4.3a'],
  ])('%s', (text, match, form, labels) => {
    expect(refs(text)).toEqual([[match, form, labels]]);
  });

  it('finds several references in one line', () => {
    expect(refs('combine (3.2) with (3.4)').map((r) => r[0])).toEqual(['(3.2)', '(3.4)']);
  });
});

describe('findReferences: exclusions and non-references', () => {
  it.each([
    'as Fig. 3.6 shows',
    'as Fig. (3.6) shows',
    'Figure 3.6 and Section 3.6',
    'see Section (3.6)',
    'in Table 3.6 of Chapter 3',
    'Example 3.6 and Exercise (3.6)',
    'on page 36 and p. (3.6)',
    'Smith (1998) wrote',
    'items (a) and (b)',
    '3.6 Heading number',
  ])('%s', (text) => {
    expect(refs(text)).toEqual([]);
  });

  it('a label definition is not a reference to itself', () => {
    const def = line('(4.43)');
    expect(findReferences(0, [def], [[100, 190, 130, 202.5]])).toEqual([]);
  });

  it('looks for exclusion words in earlier segments of the line', () => {
    const l: Line = {
      ...line('x'),
      segments: [
        { text: 'see Fig.', x0: 100, x1: 140, runCount: 1 },
        { text: '(3.6)', x0: 180, x1: 205, runCount: 1 },
      ],
    };
    expect(findReferences(0, [l])).toEqual([]);
  });
});

describe('findReferences: geometry', () => {
  it('places the box and per-label spans on the characters', () => {
    const [r] = findReferences(0, [line('by (3.6) and (3.7) we')]);
    expect(r?.box).toEqual([115, 190, 190, 202.5]);
    expect(r?.spans.map((s) => [s.label, s.rect[0], s.rect[2]])).toEqual([
      ['3.6', 115, 140],
      ['3.7', 165, 190],
    ]);
  });

  it('a single Eq. reference is one span over the whole text (a bigger target)', () => {
    const [r] = findReferences(0, [line('see Eq. 3.6')]);
    expect(r?.spans).toEqual([{ label: '3.6', rect: r?.box }]);
  });

  it('uses run pieces for x when available', () => {
    const l: Line = {
      ...line('x'),
      segments: [
        {
          text: 'see (3.6)',
          x0: 100,
          x1: 160,
          runCount: 2,
          pieces: [
            { from: 0, to: 3, x0: 100, x1: 118 },
            { from: 4, to: 9, x0: 130, x1: 160 },
          ],
        },
      ],
    };
    expect(findReferences(0, [l])[0]?.box.slice(0, 3)).toEqual([130, 190, 160]);
  });
});

describe('linkable', () => {
  it('keeps only spans whose label exists', () => {
    const all = findReferences(0, [line('(3.6) and (3.42), Eq. 7.12')]);
    const links = linkable(all, new Set(['3.6']));
    expect(links).toHaveLength(1);
    expect(links[0]?.spans.map((s) => s.label)).toEqual(['3.6']);
  });
});
