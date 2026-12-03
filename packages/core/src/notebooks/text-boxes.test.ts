import { describe, expect, it } from 'vitest';
import type { PageSize } from '../model/records.ts';
import {
  keptTextBoxes,
  moveTextBox,
  parseTextBoxes,
  placeTextBox,
  removeTextBox,
  TEXT_BOX_MIN_WIDTH,
  TEXT_BOX_WIDTH,
  TEXT_MARGIN,
  TEXT_MAX_LENGTH,
  textLineHeight,
  upsertTextBox,
} from './text-boxes.ts';

const A4: PageSize = [595, 842];

describe('placeTextBox', () => {
  it('puts the first line on the tap', () => {
    const b = placeTextBox('a', A4, 100, 200);
    expect(b).toMatchObject({ id: 'a', x: 100, w: TEXT_BOX_WIDTH, text: '' });
    expect(b.y + b.h / 2).toBeCloseTo(200);
    expect(b.h).toBeCloseTo(textLineHeight());
  });
  it('narrows near the right edge, never below the minimum', () => {
    const near = placeTextBox('a', A4, 450, 200);
    expect(near.x + near.w).toBeCloseTo(595 - TEXT_MARGIN);
    const edge = placeTextBox('a', A4, 590, 200);
    expect(edge.w).toBe(TEXT_BOX_MIN_WIDTH);
    expect(edge.x + edge.w).toBeLessThanOrEqual(595 - TEXT_MARGIN);
  });
  it('stays inside the top and bottom margins', () => {
    expect(placeTextBox('a', A4, 100, 0).y).toBe(TEXT_MARGIN);
    const low = placeTextBox('a', A4, 100, 842);
    expect(low.y + low.h).toBeCloseTo(842 - TEXT_MARGIN);
  });
});

describe('moveTextBox', () => {
  const box = { id: 'a', x: 100, y: 100, w: 200, h: 40, text: 'x' };
  it('moves by the drag', () => {
    expect(moveTextBox(box, A4, 10, -20)).toMatchObject({ x: 110, y: 80 });
  });
  it('keeps the box on the page', () => {
    expect(moveTextBox(box, A4, -500, -500)).toMatchObject({ x: 0, y: 0 });
    expect(moveTextBox(box, A4, 900, 900)).toMatchObject({ x: 395, y: 802 });
  });
});

describe('box lists', () => {
  const a = { id: 'a', x: 0, y: 0, w: 100, h: 20, text: 'one' };
  const b = { id: 'b', x: 0, y: 0, w: 100, h: 20, text: '  ' };
  it('replaces by id or appends', () => {
    expect(upsertTextBox([a], { ...a, text: 'two' })).toEqual([{ ...a, text: 'two' }]);
    expect(upsertTextBox([a], b)).toEqual([a, b]);
  });
  it('removes by id', () => {
    expect(removeTextBox([a, b], 'a')).toEqual([b]);
  });
  it('drops blank boxes', () => {
    expect(keptTextBoxes([a, b])).toEqual([a]);
  });
});

describe('parseTextBoxes', () => {
  it('keeps valid boxes', () => {
    const v = [{ id: 'a', x: 1, y: 2, w: 100, h: 20, text: 'hi' }];
    expect(parseTextBoxes(v)).toEqual(v);
  });
  it('drops malformed entries and non-arrays', () => {
    expect(parseTextBoxes('nope')).toEqual([]);
    expect(
      parseTextBoxes([
        null,
        { id: 1, x: 0, y: 0, w: 1, h: 1, text: '' },
        { id: 'a', x: Number.NaN, y: 0, w: 1, h: 1, text: '' },
        { id: 'b', x: 0, y: 0, w: 1, h: 1 },
      ]),
    ).toEqual([]);
  });
  it('caps text and widens tiny boxes', () => {
    const [b] = parseTextBoxes([
      { id: 'a', x: 0, y: 0, w: 1, h: -5, text: 'x'.repeat(TEXT_MAX_LENGTH + 10) },
    ]);
    expect(b?.text.length).toBe(TEXT_MAX_LENGTH);
    expect(b?.w).toBe(TEXT_BOX_MIN_WIDTH);
    expect(b?.h).toBe(0);
  });
});
