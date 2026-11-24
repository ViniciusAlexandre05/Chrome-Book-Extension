import { describe, expect, it } from 'vitest';
import {
  EMPTY_HISTORY,
  HISTORY_DEPTH,
  back,
  canReturn,
  forward,
  jump,
  returnToggle,
  samePlace,
  type Place,
} from './history.ts';

const at = (page: number, pageOffset = 0, zoom = 1): Place => ({ page, pageOffset, zoom });

describe('jump history', () => {
  it('starts with nowhere to return to', () => {
    expect(canReturn(EMPTY_HISTORY)).toBe(false);
    expect(returnToggle(EMPTY_HISTORY, at(3)).target).toBeNull();
    expect(back(EMPTY_HISTORY, at(3)).target).toBeNull();
    expect(forward(EMPTY_HISTORY, at(3)).target).toBeNull();
  });

  it('a jump to the same place is not a jump', () => {
    expect(jump(EMPTY_HISTORY, at(5, 0.2), at(5, 0.22))).toBe(EMPTY_HISTORY);
    expect(samePlace(at(5, 0.2), at(6, 0.2))).toBe(false);
  });

  it('Return goes back to where you were before the jump', () => {
    const h = jump(EMPTY_HISTORY, at(10, 0.3), at(74));
    expect(canReturn(h)).toBe(true);
    const m = returnToggle(h, at(74, 0.1));
    expect(m.target).toEqual(at(10, 0.3));
  });

  it('Return pressed again flips forward, and keeps flipping between the two places', () => {
    let h = jump(EMPTY_HISTORY, at(10), at(74));
    let m = returnToggle(h, at(74, 0.4)); // read a bit at 74 first
    expect(m.target).toEqual(at(10));
    h = m.history;
    m = returnToggle(h, at(10, 0.1)); // scrolled a little at 10
    expect(m.target).toEqual(at(74, 0.4)); // exactly where you were reading at 74
    h = m.history;
    m = returnToggle(h, at(74, 0.4));
    expect(m.target).toEqual(at(10, 0.1));
    h = m.history;
    m = returnToggle(h, at(10, 0.1));
    expect(m.target).toEqual(at(74, 0.4));
  });

  it('a new jump ends the flipping and clears forward', () => {
    let h = jump(EMPTY_HISTORY, at(10), at(74));
    h = returnToggle(h, at(74)).history; // at 10, flipped
    h = jump(h, at(10), at(200));
    expect(h.forward).toEqual([]);
    expect(h.flipped).toBe(false);
    expect(returnToggle(h, at(200)).target).toEqual(at(10));
  });

  it('back and forward walk the whole history like a browser', () => {
    let h = jump(EMPTY_HISTORY, at(1), at(2));
    h = jump(h, at(2), at(3));
    h = jump(h, at(3), at(4));
    let m = back(h, at(4));
    expect(m.target).toEqual(at(3));
    m = back(m.history, at(3));
    expect(m.target).toEqual(at(2));
    m = forward(m.history, at(2));
    expect(m.target).toEqual(at(3));
    m = forward(m.history, at(3));
    expect(m.target).toEqual(at(4));
    expect(forward(m.history, at(4)).target).toBeNull();
  });

  it('after Alt+→ the next Return goes back again (no flip)', () => {
    let h = jump(EMPTY_HISTORY, at(1), at(2));
    h = jump(h, at(2), at(3));
    h = back(h, at(3)).history; // at 2
    const m = forward(h, at(2)); // at 3
    expect(m.history.flipped).toBe(false);
    expect(returnToggle(m.history, at(3)).target).toEqual(at(2));
  });

  it('keeps a bounded history', () => {
    let h = EMPTY_HISTORY;
    for (let i = 0; i < HISTORY_DEPTH + 20; i++) h = jump(h, at(i), at(i + 1));
    expect(h.back).toHaveLength(HISTORY_DEPTH);
    expect(h.back[0]).toEqual(at(20)); // oldest dropped
  });

  it('remembers zoom with the place', () => {
    const h = jump(EMPTY_HISTORY, at(10, 0, 2.5), at(74));
    expect(returnToggle(h, at(74)).target?.zoom).toBe(2.5);
  });
});
