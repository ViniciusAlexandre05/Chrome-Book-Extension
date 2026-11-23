import { describe, expect, it } from 'vitest';
import type { EquationEntry } from '../model/records.ts';
import { MIN_CROP, applyOverrides, boxFromDrag, dragEdge, parseLabelInput } from './overrides.ts';

const entry = (label: string, page: number, y = 100): EquationEntry => ({
  label,
  page,
  bbox: [100, y, 400, y + 30],
  confidence: 0.8,
});

describe('applyOverrides', () => {
  it('returns the entries unchanged without overrides', () => {
    const entries = [entry('1.1', 0)];
    expect(applyOverrides(entries, [])).toBe(entries);
  });

  it('replaces the box of the same label on the same page', () => {
    const out = applyOverrides(
      [entry('1.1', 0), entry('1.2', 0, 300)],
      [{ label: '1.2', page: 0, bbox: [90, 290, 420, 340] }],
    );
    expect(out).toHaveLength(2);
    expect(out[1]).toEqual({ label: '1.2', page: 0, bbox: [90, 290, 420, 340], confidence: 1 });
  });

  it('leaves a same-label definition on another page alone (duplicate labels)', () => {
    const out = applyOverrides(
      [entry('1.1', 0), entry('1.1', 50)],
      [{ label: '1.1', page: 50, bbox: [0, 0, 10, 10] }],
    );
    expect(out[0]?.bbox).toEqual([100, 100, 400, 130]);
    expect(out[1]?.bbox).toEqual([0, 0, 10, 10]);
  });

  it('adds manual equations, in page and top order', () => {
    const out = applyOverrides(
      [entry('1.1', 0, 100), entry('1.3', 2)],
      [
        { label: '1.2', page: 0, bbox: [100, 400, 300, 430] },
        { label: '1.0', page: 0, bbox: [100, 20, 300, 50] },
      ],
    );
    expect(out.map((e) => e.label)).toEqual(['1.0', '1.1', '1.2', '1.3']);
  });

  it('does not mutate the override boxes it copies', () => {
    const bbox: [number, number, number, number] = [1, 2, 30, 40];
    const out = applyOverrides([], [{ label: '1.1', page: 0, bbox }]);
    out[0]?.bbox.splice(0, 1, 99);
    expect(bbox[0]).toBe(1);
  });
});

describe('dragEdge', () => {
  const box: [number, number, number, number] = [100, 100, 200, 150];
  it('moves each edge', () => {
    expect(dragEdge(box, 'left', -10, 600, 800)).toEqual([90, 100, 200, 150]);
    expect(dragEdge(box, 'right', 10, 600, 800)).toEqual([100, 100, 210, 150]);
    expect(dragEdge(box, 'top', -5, 600, 800)).toEqual([100, 95, 200, 150]);
    expect(dragEdge(box, 'bottom', 5, 600, 800)).toEqual([100, 100, 200, 155]);
  });
  it('stays inside the page', () => {
    expect(dragEdge(box, 'left', -500, 600, 800)[0]).toBe(0);
    expect(dragEdge(box, 'right', 900, 600, 800)[2]).toBe(600);
    expect(dragEdge(box, 'top', -500, 600, 800)[1]).toBe(0);
    expect(dragEdge(box, 'bottom', 900, 600, 800)[3]).toBe(800);
  });
  it('never inverts or collapses the box', () => {
    expect(dragEdge(box, 'left', 500, 600, 800)[0]).toBe(200 - MIN_CROP);
    expect(dragEdge(box, 'bottom', -500, 600, 800)[3]).toBe(100 + MIN_CROP);
  });
});

describe('boxFromDrag', () => {
  it('normalizes any drag direction', () => {
    expect(boxFromDrag([300, 200], [100, 150], 600, 800)).toEqual([100, 150, 300, 200]);
  });
  it('clips to the page', () => {
    expect(boxFromDrag([-20, -5], [50, 60], 600, 800)).toEqual([0, 0, 50, 60]);
  });
  it('ignores a click or a tiny drag', () => {
    expect(boxFromDrag([10, 10], [12, 40], 600, 800)).toBeNull();
  });
});

describe('parseLabelInput', () => {
  it.each([
    ['3.6', '3.6'],
    ['(3.6)', '3.6'],
    [' ( 2.10a ) ', '2.10a'],
    ['A.1', 'A.1'],
    ['4.2.1', '4.2.1'],
  ])('%s → %s', (input, label) => {
    expect(parseLabelInput(input)).toBe(label);
  });
  it('forgives a missing paren', () => {
    expect(parseLabelInput('(3.6')).toBe('3.6');
    expect(parseLabelInput('3.6)')).toBe('3.6');
  });
  it.each(['', '3', 'x.1', 'eq 3.6', '3.6.'])('rejects %j', (input) => {
    expect(parseLabelInput(input)).toBeNull();
  });
});
