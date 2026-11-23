import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPLIT,
  DIVIDER_PX,
  PANE_COUNT,
  dividerFraction,
  dividers,
  focusAfterLayout,
  gridTemplate,
  paneCells,
} from './split.ts';

describe('split layouts', () => {
  it('has one cell per pane', () => {
    for (const layout of ['1', '2h', '2v', '4'] as const) {
      expect(paneCells(layout)).toHaveLength(PANE_COUNT[layout]);
    }
  });

  it('places panes left to right, then top to bottom', () => {
    expect(paneCells('2h')).toEqual([
      { row: 1, col: 1 },
      { row: 1, col: 3 },
    ]);
    expect(paneCells('2v')).toEqual([
      { row: 1, col: 1 },
      { row: 3, col: 1 },
    ]);
    expect(paneCells('4').map((c) => `${c.row},${c.col}`)).toEqual(['1,1', '1,3', '3,1', '3,3']);
  });

  it('builds grid tracks with divider tracks where split', () => {
    expect(gridTemplate('1', DEFAULT_SPLIT)).toEqual({
      columns: 'minmax(0, 1fr)',
      rows: 'minmax(0, 1fr)',
    });
    const t = gridTemplate('2h', { x: 0.3, y: 0.5 });
    expect(t.columns).toBe(`minmax(0, 0.3fr) ${DIVIDER_PX}px minmax(0, 0.7fr)`);
    expect(t.rows).toBe('minmax(0, 1fr)');
    expect(gridTemplate('4', DEFAULT_SPLIT).rows).toContain(`${DIVIDER_PX}px`);
  });

  it('lists the dividers each layout has', () => {
    expect(dividers('1')).toEqual([]);
    expect(dividers('2h')).toEqual(['x']);
    expect(dividers('2v')).toEqual(['y']);
    expect(dividers('4')).toEqual(['x', 'y']);
  });
});

describe('dividerFraction', () => {
  it('maps the pointer to the share of the first pane', () => {
    expect(dividerFraction(503, 1006)).toBeCloseTo(0.5);
  });
  it('keeps both panes at least the minimum size', () => {
    expect(dividerFraction(10, 1006)).toBeCloseTo(160 / 1000);
    expect(dividerFraction(1000, 1006)).toBeCloseTo(840 / 1000);
  });
  it('shares a tiny area evenly instead of failing', () => {
    expect(dividerFraction(5, 200)).toBeCloseTo(0.5);
    expect(dividerFraction(0, 4)).toBe(0.5);
  });
});

describe('focusAfterLayout', () => {
  it('keeps the focused pane when it survives, else takes the last', () => {
    expect(focusAfterLayout(1, '4')).toBe(1);
    expect(focusAfterLayout(3, '2h')).toBe(1);
    expect(focusAfterLayout(2, '1')).toBe(0);
  });
});
