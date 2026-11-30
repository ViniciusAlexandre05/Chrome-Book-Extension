import { describe, expect, it } from 'vitest';
import { KeepAwakePolicy } from './keep-awake.ts';

const MIN = 60_000;

describe('KeepAwakePolicy', () => {
  it('holds from the start until the idle time passes', () => {
    const p = new KeepAwakePolicy(10, 1000);
    expect(p.shouldHold(1000)).toBe(true);
    expect(p.remaining(1000)).toBe(10 * MIN);
    expect(p.shouldHold(1000 + 10 * MIN - 1)).toBe(true);
    expect(p.shouldHold(1000 + 10 * MIN)).toBe(false);
    expect(p.remaining(1000 + 10 * MIN)).toBeNull();
  });

  it('input extends the hold, and revives it after it lapsed', () => {
    const p = new KeepAwakePolicy(5, 0);
    p.input(4 * MIN);
    expect(p.shouldHold(8 * MIN)).toBe(true);
    expect(p.remaining(8 * MIN)).toBe(1 * MIN);
    expect(p.shouldHold(9 * MIN)).toBe(false);
    p.input(20 * MIN);
    expect(p.shouldHold(20 * MIN)).toBe(true);
  });

  it('0 minutes never holds', () => {
    const p = new KeepAwakePolicy(0, 0);
    p.input(5);
    expect(p.shouldHold(5)).toBe(false);
    expect(p.remaining(5)).toBeNull();
  });

  it('treats bad minute values as off', () => {
    expect(new KeepAwakePolicy(Number.NaN, 0).shouldHold(0)).toBe(false);
    expect(new KeepAwakePolicy(-3, 0).shouldHold(0)).toBe(false);
  });

  it('changing the minutes applies to the current idle period', () => {
    const p = new KeepAwakePolicy(10, 0);
    p.setMinutes(1);
    expect(p.shouldHold(2 * MIN)).toBe(false);
    p.setMinutes(30);
    expect(p.shouldHold(2 * MIN)).toBe(true);
    p.setMinutes(0);
    expect(p.shouldHold(2 * MIN)).toBe(false);
  });

  it('an older timestamp never moves the last input back', () => {
    const p = new KeepAwakePolicy(10, 100 * MIN);
    p.input(50 * MIN);
    expect(p.shouldHold(50 * MIN)).toBe(false); // before the last known input: don't trust it
    expect(p.shouldHold(105 * MIN)).toBe(true);
    expect(p.shouldHold(110 * MIN)).toBe(false);
  });
});
