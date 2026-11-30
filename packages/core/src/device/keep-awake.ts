/**
 * Keep-screen-on policy (§10.1 "Keep the screen on while reading", T2.2.4).
 *
 * The lock is held while a book is open and the reader touched it recently. After `minutes`
 * without input it's released and the system timeout takes over, so a tablet left on the desk
 * with a book open still goes to sleep.
 */
export class KeepAwakePolicy {
  private lastInput: number;
  private idleMs: number;

  /** `minutes` 0 = never hold the lock. `now` counts as the first input (the book just opened). */
  constructor(minutes: number, now: number) {
    this.idleMs = idleMs(minutes);
    this.lastInput = now;
  }

  setMinutes(minutes: number): void {
    this.idleMs = idleMs(minutes);
  }

  /** The reader scrolled, tapped, typed… */
  input(now: number): void {
    // Out-of-order (older) timestamps never move the last input back. Callers pass a monotonic
    // clock (performance.now), so a device time change can't stretch the hold either.
    this.lastInput = Math.max(this.lastInput, now);
  }

  shouldHold(now: number): boolean {
    return this.idleMs > 0 && now >= this.lastInput && now < this.lastInput + this.idleMs;
  }

  /** Milliseconds until `shouldHold` turns false without more input, or null if it's false now. */
  remaining(now: number): number | null {
    return this.shouldHold(now) ? this.lastInput + this.idleMs - now : null;
  }
}

function idleMs(minutes: number): number {
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : 0;
}
