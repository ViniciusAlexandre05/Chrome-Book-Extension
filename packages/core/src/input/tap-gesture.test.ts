import { describe, expect, it } from 'vitest';
import { TAP_LAND_MS, TAP_MAX_MS, TAP_SLOP_PX, TapRecognizer } from './tap-gesture.ts';

const p = (id: number, t: number, x = 100 * id, y = 100) => ({ id, x, y, t });

describe('TapRecognizer', () => {
  it('a quick two-finger tap', () => {
    const r = new TapRecognizer();
    r.pointerDown(p(1, 0));
    r.pointerDown(p(2, 20));
    expect(r.pointerUp(p(1, 120))).toBe(0); // not over until the last finger
    expect(r.pointerUp(p(2, 130))).toBe(2);
  });

  it('three fingers', () => {
    const r = new TapRecognizer();
    for (const id of [1, 2, 3]) r.pointerDown(p(id, id * 10));
    let n = 0;
    for (const id of [1, 2, 3]) n = r.pointerUp(p(id, 200 + id));
    expect(n).toBe(3);
  });

  it('one finger is no gesture tap (that is a normal tap)', () => {
    const r = new TapRecognizer();
    r.pointerDown(p(1, 0));
    expect(r.pointerUp(p(1, 50))).toBe(0);
  });

  it('a pinch or a scroll moves too far', () => {
    const r = new TapRecognizer();
    r.pointerDown(p(1, 0));
    r.pointerDown(p(2, 10));
    r.pointerMove({ ...p(2, 60), x: 200 + TAP_SLOP_PX + 1 });
    r.pointerUp(p(1, 100));
    expect(r.pointerUp(p(2, 110))).toBe(0);
  });

  it('too slow, or fingers landing apart, is not a tap', () => {
    const slow = new TapRecognizer();
    slow.pointerDown(p(1, 0));
    slow.pointerDown(p(2, 10));
    slow.pointerUp(p(1, TAP_MAX_MS));
    expect(slow.pointerUp(p(2, TAP_MAX_MS + 1))).toBe(0);
    const late = new TapRecognizer();
    late.pointerDown(p(1, 0));
    late.pointerDown(p(2, TAP_LAND_MS + 1));
    late.pointerUp(p(1, 200));
    expect(late.pointerUp(p(2, 210))).toBe(0);
  });

  it('a cancelled touch spoils the tap; the next one starts clean', () => {
    const r = new TapRecognizer();
    r.pointerDown(p(1, 0));
    r.pointerDown(p(2, 10));
    r.cancel(1);
    expect(r.pointerUp(p(2, 50))).toBe(0);
    r.pointerDown(p(1, 1000));
    r.pointerDown(p(2, 1010));
    r.pointerUp(p(1, 1100));
    expect(r.pointerUp(p(2, 1110))).toBe(2);
  });

  it('an unknown finger lifting is ignored', () => {
    expect(new TapRecognizer().pointerUp(p(9, 0))).toBe(0);
  });
});
