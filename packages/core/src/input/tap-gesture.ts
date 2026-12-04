/**
 * Multi-finger taps (§10.3 "tablet gestures", T2.2.11): two or three fingers that touch, barely
 * move and lift quickly, e.g. a two-finger tap to undo ink, three to go back (↩ Return). A pinch
 * or a scroll moves too far, and a long press takes too long, so neither is a tap. Pure: the
 * view feeds it touch pointer events as plain data.
 */
export const TAP_MAX_MS = 350;
/** Fingers must all land within this window to count as one tap. */
export const TAP_LAND_MS = 150;
export const TAP_SLOP_PX = 12;

export interface TouchPoint {
  id: number;
  x: number;
  y: number;
  t: number;
}

export class TapRecognizer {
  private readonly down = new Map<number, TouchPoint>();
  private first = 0;
  private fingers = 0;
  private spoiled = false;

  pointerDown(p: TouchPoint): void {
    if (this.down.size === 0) {
      this.first = p.t;
      this.fingers = 0;
      this.spoiled = false;
    }
    if (p.t - this.first > TAP_LAND_MS) this.spoiled = true; // a late finger: some other gesture
    this.down.set(p.id, p);
    this.fingers = Math.max(this.fingers, this.down.size);
  }

  pointerMove(p: TouchPoint): void {
    const start = this.down.get(p.id);
    if (start && Math.hypot(p.x - start.x, p.y - start.y) > TAP_SLOP_PX) this.spoiled = true;
  }

  /** The finger count of a tap that just ended (2, 3…), or 0 when it wasn't one (or not over). */
  pointerUp(p: TouchPoint): number {
    const start = this.down.get(p.id);
    if (!start) return 0;
    this.pointerMove(p);
    this.down.delete(p.id);
    if (this.down.size > 0) return 0; // the tap ends with the last finger
    const ok = !this.spoiled && p.t - this.first <= TAP_MAX_MS && this.fingers >= 2;
    return ok ? this.fingers : 0;
  }

  /** The system took the touch (a palm, a gesture): no tap. */
  cancel(id: number): void {
    this.down.delete(id);
    this.spoiled = true;
  }
}
