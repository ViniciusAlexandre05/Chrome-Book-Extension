import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewPosition } from '@reader/core';
import { POSITION_SAVE_DELAY_MS, PositionSaver, samePosition } from './position-saver';

const at = (page: number, pageOffset = 0): ViewPosition => ({ page, pageOffset, zoom: 1 });

describe('PositionSaver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('saves once after the reader pauses', async () => {
    const saved: ViewPosition[] = [];
    const s = new PositionSaver(async (p) => void saved.push(p), null);
    s.update(at(1));
    s.update(at(2));
    s.update(at(3));
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(POSITION_SAVE_DELAY_MS);
    expect(saved).toEqual([at(3)]);
  });

  it('flush saves at once (page hidden / closing) and cancels the timer', async () => {
    const saved: ViewPosition[] = [];
    const s = new PositionSaver(async (p) => void saved.push(p), null);
    s.update(at(5));
    await s.flush();
    expect(saved).toEqual([at(5)]);
    await vi.advanceTimersByTimeAsync(POSITION_SAVE_DELAY_MS * 2);
    expect(saved).toHaveLength(1);
  });

  it('skips writes when the position did not change', async () => {
    const saved: ViewPosition[] = [];
    const s = new PositionSaver(async (p) => void saved.push(p), at(7, 0.5));
    s.update(at(7, 0.50000001));
    await s.flush();
    expect(saved).toEqual([]);
    await s.flush(); // nothing pending
    expect(saved).toEqual([]);
  });

  it('reports a failed save instead of throwing', async () => {
    const errors: unknown[] = [];
    const s = new PositionSaver(
      async () => {
        throw new Error('quota');
      },
      null,
      (e) => errors.push(e),
    );
    s.update(at(1));
    await expect(s.flush()).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
  });
});

describe('samePosition', () => {
  it('compares page, offset and zoom', () => {
    expect(samePosition(at(1, 0.2), at(1, 0.2))).toBe(true);
    expect(samePosition(at(1, 0.2), at(2, 0.2))).toBe(false);
    expect(samePosition(at(1, 0.2), { page: 1, pageOffset: 0.2, zoom: 2 })).toBe(false);
    expect(samePosition(at(1), null)).toBe(false);
  });
});
