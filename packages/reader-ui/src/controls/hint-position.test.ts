import { describe, expect, it } from 'vitest';
import { HINT_GAP, HINT_MARGIN, placeHint } from './hint-position';

const view = { width: 800, height: 600 };
const size = { width: 60, height: 24 };

describe('placeHint (T2.8.3)', () => {
  it('centers the hint above the button', () => {
    const p = placeHint({ left: 100, top: 300, width: 40, height: 40 }, size, view);
    expect(p).toEqual({ left: 90, top: 300 - HINT_GAP - 24, below: false });
  });

  it('stays on screen at the left and right edges', () => {
    expect(placeHint({ left: 0, top: 300, width: 20, height: 20 }, size, view).left).toBe(
      HINT_MARGIN,
    );
    expect(placeHint({ left: 790, top: 300, width: 10, height: 20 }, size, view).left).toBe(
      800 - HINT_MARGIN - 60,
    );
  });

  it('goes below the button when there is no room above', () => {
    const p = placeHint({ left: 100, top: 4, width: 40, height: 40 }, size, view);
    expect(p).toEqual({ left: 90, top: 44 + HINT_GAP, below: true });
  });

  it('a hint wider than the screen starts at the margin', () => {
    const p = placeHint(
      { left: 100, top: 300, width: 40, height: 40 },
      { width: 900, height: 24 },
      view,
    );
    expect(p.left).toBe(HINT_MARGIN);
  });
});
