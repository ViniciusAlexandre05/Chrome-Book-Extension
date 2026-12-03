import { describe, expect, it } from 'vitest';
import { BREAK_INTERVAL_MS, BREAK_MAX_STEP_MS, BreakTimer } from './break-timer.ts';

const STEP = 15_000;

/** Ticks every 15 s for `ms`; returns how many reminders fired. */
function run(t: BreakTimer, from: number, ms: number, visible = true): number {
  let fired = 0;
  for (let now = from; now <= from + ms; now += STEP) if (t.tick(now, visible)) fired++;
  return fired;
}

describe('BreakTimer', () => {
  it('fires after 20 minutes of reading, then starts over', () => {
    const t = new BreakTimer();
    expect(run(t, 0, BREAK_INTERVAL_MS - STEP)).toBe(0);
    expect(t.tick(BREAK_INTERVAL_MS, true)).toBe(true);
    expect(t.elapsed).toBe(0);
    expect(run(t, BREAK_INTERVAL_MS + STEP, 2 * BREAK_INTERVAL_MS)).toBe(2);
  });

  it('time away from the reader does not count', () => {
    const t = new BreakTimer();
    run(t, 0, 10 * 60_000);
    run(t, 10 * 60_000 + STEP, 30 * 60_000, false); // hidden for half an hour
    expect(t.elapsed).toBeLessThan(11 * 60_000);
  });

  it('a long gap (sleep) is a pause, not reading', () => {
    const t = new BreakTimer();
    t.tick(0, true);
    expect(t.tick(BREAK_MAX_STEP_MS + 1, true)).toBe(false);
    expect(t.elapsed).toBe(0);
    t.tick(BREAK_MAX_STEP_MS + 1 + STEP, true);
    expect(t.elapsed).toBe(STEP);
  });

  it('a clock going backwards counts nothing', () => {
    const t = new BreakTimer(1000);
    t.tick(5000, true);
    expect(t.tick(4000, true)).toBe(false);
    expect(t.elapsed).toBe(0);
  });
});
