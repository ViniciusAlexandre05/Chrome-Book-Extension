import type { ViewPosition } from '@reader/core';

/** Writes after the reader stops moving for this long (one IndexedDB write per pause). */
export const POSITION_SAVE_DELAY_MS = 1000;

/**
 * Debounced saving of the reading position, flushed when the page is hidden or closed
 * (CLAUDE.md "Never lose input"): `flush` is wired to `pagehide`/`visibilitychange` and called
 * on close. Saves only when the position actually changed.
 */
export class PositionSaver {
  private pending: ViewPosition | null = null;
  private lastSaved: ViewPosition | null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly save: (position: ViewPosition) => Promise<void>;
  private readonly onError: (err: unknown) => void;

  constructor(
    save: (position: ViewPosition) => Promise<void>,
    initial: ViewPosition | null,
    onError: (err: unknown) => void = () => {},
  ) {
    this.save = save;
    this.lastSaved = initial;
    this.onError = onError;
  }

  /** The reader moved; save after a pause. */
  update(position: ViewPosition): void {
    this.pending = position;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), POSITION_SAVE_DELAY_MS);
  }

  /** Saves now if something is pending (page hidden or closing). */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const position = this.pending;
    this.pending = null;
    if (!position || samePosition(position, this.lastSaved)) return;
    this.lastSaved = position;
    try {
      await this.save(position);
    } catch (err) {
      this.onError(err);
    }
  }
}

/** Equal within a hair: sub-pixel scroll jitter shouldn't cause writes. */
export function samePosition(a: ViewPosition, b: ViewPosition | null): boolean {
  return (
    !!b &&
    a.page === b.page &&
    Math.abs(a.pageOffset - b.pageOffset) < 1e-4 &&
    Math.abs(a.zoom - b.zoom) < 1e-6
  );
}
