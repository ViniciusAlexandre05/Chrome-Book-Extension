import { describe, expect, it } from 'vitest';
import type { PageSize } from '../model/records.ts';
import {
  EMBED_MARGIN,
  EMBED_PAD,
  EMBED_SCALE,
  embedTag,
  parseEmbeds,
  placeEmbed,
  placeEquationEmbed,
  removeEmbedAt,
  type EquationDrop,
} from './embeds.ts';

const A4: PageSize = [595, 842];
const drop: EquationDrop = { bookId: 'b', label: '3.6', page: 73, bbox: [100, 200, 300, 230] };

describe('placeEquationEmbed', () => {
  it('centers the equation at the window’s scale on the drop point', () => {
    const e = placeEquationEmbed(drop, A4, 300, 400);
    expect(e).toMatchObject({ kind: 'equation', bookId: 'b', page: 73, label: '3.6' });
    expect(e.bbox).toEqual([100, 200, 300, 230]);
    expect(e.w).toBe((200 + 2 * EMBED_PAD) * EMBED_SCALE);
    expect(e.h).toBe((30 + 2 * EMBED_PAD) * EMBED_SCALE);
    expect(e.x + e.w / 2).toBeCloseTo(300);
    expect(e.y + e.h / 2).toBeCloseTo(400);
  });
  it('scales a wide equation down to fit between the margins', () => {
    const wide = placeEquationEmbed({ ...drop, bbox: [0, 0, 1000, 50] }, A4, 300, 400);
    expect(wide.w).toBeCloseTo(595 - 2 * EMBED_MARGIN);
    expect(wide.h / wide.w).toBeCloseTo((50 + 2 * EMBED_PAD) / (1000 + 2 * EMBED_PAD));
    expect(wide.x).toBeCloseTo(EMBED_MARGIN);
  });
  it('stays on the page near an edge', () => {
    const e = placeEquationEmbed(drop, A4, 590, 840);
    expect(e.x + e.w).toBeLessThanOrEqual(595 - EMBED_MARGIN + 1e-9);
    expect(e.y + e.h).toBeLessThanOrEqual(842 - EMBED_MARGIN + 1e-9);
    const top = placeEquationEmbed(drop, A4, 0, 0);
    expect([top.x, top.y]).toEqual([EMBED_MARGIN, EMBED_MARGIN]);
  });
  it('copies the bbox (the drop can change later)', () => {
    const d: EquationDrop = { ...drop, bbox: [1, 2, 3, 4] };
    const e = placeEquationEmbed(d, A4, 100, 100);
    d.bbox[0] = 99;
    expect(e.bbox[0]).toBe(1);
  });
});

describe('placeEmbed (snips)', () => {
  it('places a snip: no label, its own kind', () => {
    const e = placeEmbed(
      { kind: 'snip', bookId: 'b', page: 2, bbox: [0, 0, 100, 50] },
      A4,
      300,
      300,
    );
    expect(e.kind).toBe('snip');
    expect('label' in e).toBe(false);
    expect(e.w).toBe((100 + 2 * EMBED_PAD) * EMBED_SCALE);
  });
});

describe('embedTag', () => {
  it('reads "(3.6) · p. 74"', () => {
    expect(embedTag({ label: '3.6' }, 'p. 74')).toBe('(3.6) · p. 74');
    expect(embedTag({}, 'p. 74')).toBe('p. 74');
  });
});

describe('embed lists', () => {
  it('removes by index', () => {
    const a = placeEquationEmbed(drop, A4, 100, 100);
    const b = placeEquationEmbed({ ...drop, label: '3.7' }, A4, 100, 300);
    expect(removeEmbedAt([a, b], 0)).toEqual([b]);
    expect(removeEmbedAt([a, b], 5)).toEqual([a, b]);
  });
});

describe('parseEmbeds', () => {
  it('keeps valid embeds', () => {
    const e = placeEquationEmbed(drop, A4, 100, 100);
    expect(parseEmbeds([e])).toEqual([e]);
  });
  it('drops malformed entries', () => {
    const e = placeEquationEmbed(drop, A4, 100, 100);
    expect(parseEmbeds('x')).toEqual([]);
    expect(
      parseEmbeds([
        null,
        { ...e, kind: 'video' },
        { ...e, bookId: 3 },
        { ...e, page: -1 },
        { ...e, page: 1.5 },
        { ...e, x: Number.NaN },
        { ...e, bbox: [1, 2, 3] },
        { ...e, bbox: [1, 2, 3, 'x'] },
      ]),
    ).toEqual([]);
  });
  it('drops a non-string label and widens a degenerate box', () => {
    const e = placeEquationEmbed(drop, A4, 100, 100);
    const [p] = parseEmbeds([{ ...e, label: 7, w: 0, h: -3 }]);
    expect(p?.label).toBeUndefined();
    expect(p?.w).toBeGreaterThan(0);
    expect(p?.h).toBeGreaterThan(0);
  });
});
