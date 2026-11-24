import { describe, expect, it } from 'vitest';
import { restorePanes } from './workspace.ts';

const at = (page: number, pageOffset = 0, zoom = 1) => ({ page, pageOffset, zoom });
const pane = (page: number, pageOffset = 0, zoom = 1) => ({
  kind: 'pdf',
  position: at(page, pageOffset, zoom),
});
const fallback = at(7, 0.5);

describe('restorePanes', () => {
  it('restores a saved split as it was', () => {
    const r = restorePanes(
      {
        layout: '2h',
        panes: [pane(3, 0.25, 1.5), pane(140, 0.1)],
        focusedPane: 1,
        split: { x: 0.3, y: 0.5 },
      },
      500,
      fallback,
    );
    expect(r).toEqual({
      layout: '2h',
      positions: [at(3, 0.25, 1.5), at(140, 0.1)],
      focusedPane: 1,
      split: { x: 0.3, y: 0.5 },
    });
  });

  it('falls back to one pane at the last reading position', () => {
    for (const saved of [null, {}, { layout: 'nine', panes: 'x' }]) {
      expect(restorePanes(saved, 500, fallback)).toEqual({
        layout: '1',
        positions: [fallback],
        focusedPane: 0,
        split: { x: 0.5, y: 0.5 },
      });
    }
  });

  it('fills missing or broken panes from the first good one', () => {
    const r = restorePanes(
      { layout: '4', panes: [pane(10), { kind: 'pdf', position: { page: 'x' } }] },
      500,
      fallback,
    );
    expect(r.positions).toEqual([at(10), at(10), at(10), at(10)]);
  });

  it('keeps places inside the book and numbers sane', () => {
    const r = restorePanes(
      { layout: '2v', panes: [pane(9999, 3, -2), pane(-4, -1, Infinity)] },
      500,
      fallback,
    );
    expect(r.positions).toEqual([at(499, 1, 1), at(0, 0, 1)]);
  });

  it('clamps focus and dividers', () => {
    const r = restorePanes(
      { layout: '2h', panes: [pane(1), pane(2)], focusedPane: 3, split: { x: 0.99, y: 'a' } },
      500,
      fallback,
    );
    expect(r.focusedPane).toBe(1);
    expect(r.split).toEqual({ x: 0.9, y: 0.5 });
  });

  it('drops panes beyond the layout', () => {
    const r = restorePanes({ layout: '1', panes: [pane(1), pane(2), pane(3)] }, 500, fallback);
    expect(r.positions).toEqual([at(1)]);
  });
});
