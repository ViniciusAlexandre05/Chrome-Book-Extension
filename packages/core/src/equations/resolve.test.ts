import { describe, expect, it } from 'vitest';
import type { EquationEntry } from '../model/records.ts';
import { entryPosition, resolveLabel, searchLabels } from './resolve.ts';

const e = (label: string, page: number, top = 100): EquationEntry => ({
  label,
  page,
  bbox: [100, top, 500, top + 20],
  confidence: 1,
});

describe('resolveLabel', () => {
  const entries = [e('3.1', 10), e('3.2', 11), e('3.1', 40), e('3.2', 41), e('4.1', 50)];

  it('finds a unique label anywhere', () => {
    expect(resolveLabel(entries, '4.1', 0)?.page).toBe(50);
  });

  it('prefers the definition closest before the reference (exercises reuse numbers)', () => {
    expect(resolveLabel(entries, '3.1', 12)?.page).toBe(10);
    expect(resolveLabel(entries, '3.1', 45)?.page).toBe(40);
    expect(resolveLabel(entries, '3.1', 40)?.page).toBe(40); // same page counts as before
  });

  it('falls back to the nearest one after (forward references)', () => {
    expect(resolveLabel(entries, '3.2', 5)?.page).toBe(11);
  });

  it('is null for an unknown label', () => {
    expect(resolveLabel(entries, '9.9', 5)).toBeNull();
  });
});

describe('entryPosition', () => {
  it('scrolls to a little above the equation', () => {
    expect(entryPosition(e('3.1', 7, 324), 720)).toEqual({ page: 7, pageOffset: 300 / 720 });
    expect(entryPosition(e('3.1', 7, 10), 720)).toEqual({ page: 7, pageOffset: 0 });
  });
});

describe('searchLabels', () => {
  const entries = [
    e('3.10', 5),
    e('3.6', 3),
    e('3.61', 9),
    e('A.1', 90),
    e('13.6', 60),
    e('3.6a', 4),
  ];

  it('puts the exact label first, then labels starting with the query in label order', () => {
    expect(searchLabels(entries, '3.6').map((x) => x.label)).toEqual(['3.6', '3.6a', '3.61']);
  });

  it('ignores parentheses, spaces and an "Eq." prefix', () => {
    expect(searchLabels(entries, ' (3.6 ')[0]?.label).toBe('3.6');
    expect(searchLabels(entries, 'Eq. 3.6')[0]?.label).toBe('3.6');
  });

  it('lists everything in label order for an empty query, appendices last', () => {
    expect(searchLabels(entries, '').map((x) => x.label)).toEqual([
      '3.6',
      '3.6a',
      '3.10',
      '3.61',
      '13.6',
      'A.1',
    ]);
  });

  it('respects the limit', () => {
    expect(searchLabels(entries, '', 2)).toHaveLength(2);
  });
});
