/**
 * The optional 20-20-20 nudge (§10.1, T1.7.3): after 20 minutes of reading, a gentle reminder to
 * look 20 feet (6 m) away for 20 seconds. Only time with the reader visible counts, and a long
 * gap between ticks (the device slept, the tab was frozen) counts as a pause, not as reading.
 */
export const BREAK_INTERVAL_MS = 20 * 60 * 1000;
/** A tick this long after the last one means time passed without the reader in use. */
export const BREAK_MAX_STEP_MS = 60 * 1000;

export class BreakTimer {
  private readMs = 0;
  private last: number | null = null;

  constructor(private readonly interval = BREAK_INTERVAL_MS) {}

  /** Called now and then (e.g. every 15 s). True when it's time for a break (then it restarts). */
  tick(now: number, visible: boolean): boolean {
    const step = this.last === null ? 0 : now - this.last;
    this.last = now;
    if (!visible || step <= 0 || step > BREAK_MAX_STEP_MS) return false;
    this.readMs += step;
    if (this.readMs < this.interval) return false;
    this.readMs = 0;
    return true;
  }

  /** Reading time counted towards the next break, ms. */
  get elapsed(): number {
    return this.readMs;
  }
}
