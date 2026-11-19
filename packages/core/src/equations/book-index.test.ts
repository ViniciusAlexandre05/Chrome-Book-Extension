import { describe, expect, it } from 'vitest';
import { BookIndex } from './book-index.ts';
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

/** A page with prose, two labeled equations and a reference to `refTo`. */
function page(first: number, chapter: number, refTo: string): Line[] {
  return [
    ...Array.from({ length: 6 }, (_, i) =>
      line(100 + i * 14, ['lorem ipsum dolor sit amet consectetur', 72, 540]),
    ),
    line(220, ['x = y', 220, 300], [`(${chapter}.${first})`, 508, 540]),
    line(250, ['lorem ipsum dolor sit amet consectetur', 72, 540]),
    line(280, ['a = b', 220, 300], [`(${chapter}.${first + 1})`, 508, 540]),
    line(310, [`as shown in (${refTo}) above, lorem ipsum`, 72, 540]),
  ];
}

describe('BookIndex', () => {
  it('indexes pages in any order and reports them in book order', () => {
    const index = new BookIndex();
    // Outward from page 2, as the indexer does.
    index.addPage(2, page(5, 1, '1.1'));
    index.addPage(3, page(7, 1, '1.5'));
    index.addPage(1, page(3, 1, '1.1'));
    index.addPage(0, page(1, 1, '1.4'));
    const s = index.snapshot();
    expect(s.indexedPages).toEqual([0, 1, 2, 3]);
    expect(s.entries.map((e) => `${e.page}:${e.label}`)).toEqual([
      '0:1.1',
      '0:1.2',
      '1:1.3',
      '1:1.4',
      '2:1.5',
      '2:1.6',
      '3:1.7',
      '3:1.8',
    ]);
    expect(s.style).toMatchObject({ side: 'right' });
    expect(s.entries[0]?.bbox).toEqual([220, 210, 540, 222.5]);
  });

  it('collects references with their spans, but not the label definitions', () => {
    const index = new BookIndex();
    index.addPage(0, page(1, 1, '1.2'));
    const s = index.snapshot();
    expect(s.references).toHaveLength(1);
    expect(s.references[0]).toMatchObject({ page: 0, labels: ['1.2'] });
    expect(s.references[0]?.spans[0]?.label).toBe('1.2');
  });

  it('re-adding a page replaces it, and reports size and membership', () => {
    const index = new BookIndex();
    index.addPage(0, page(1, 1, '1.1'));
    index.addPage(0, page(1, 1, '1.1'));
    expect(index.size).toBe(1);
    expect(index.has(0)).toBe(true);
    expect(index.has(1)).toBe(false);
  });

  it('is empty before any page', () => {
    expect(new BookIndex().snapshot()).toEqual({
      entries: [],
      references: [],
      style: null,
      indexedPages: [],
    });
  });
});
