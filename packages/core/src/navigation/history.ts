/**
 * Jump history of one pane (PLAN.md §6, T1.4.2). Only jumps are recorded (marker clicks,
 * equation "Go to", table-of-contents clicks, typed page numbers), never scrolling.
 *
 * - `jump(from, to)`: remembers `from`; a new jump clears the forward list.
 * - `back` / `forward` (Alt+← / Alt+→): browser-like.
 * - `returnToggle` (↩ Return, Alt+Backspace): back to where you were before the last jump;
 *   pressed again, forward to the jump's target, and so on: it flips between the two places
 *   until the next jump. The place you leave is stored as you left it (scrolled), so a flip
 *   brings you back to exactly where you were reading.
 */
import type { ViewPosition } from '../model/records.ts';

export type Place = Pick<ViewPosition, 'page' | 'pageOffset' | 'zoom'>;

export interface JumpHistory {
  /** Older places, most recent last. */
  back: readonly Place[];
  /** Places returned from, most recent last. */
  forward: readonly Place[];
  /** The last move was a Return/back: the next Return goes forward (the flip). */
  flipped: boolean;
}

export const EMPTY_HISTORY: JumpHistory = { back: [], forward: [], flipped: false };

/** How many places each list keeps. */
export const HISTORY_DEPTH = 50;
/** Closer than this (fraction of a page, same page) is the same place: not a jump. */
const SAME_PLACE = 0.05;

export function samePlace(a: Place, b: Place): boolean {
  return a.page === b.page && Math.abs(a.pageOffset - b.pageOffset) < SAME_PLACE;
}

const push = (list: readonly Place[], p: Place) => [...list, p].slice(-HISTORY_DEPTH);

/** A jump from `from` to `to`. Going nowhere (same place) records nothing. */
export function jump(h: JumpHistory, from: Place, to: Place): JumpHistory {
  if (samePlace(from, to)) return h;
  return { back: push(h.back, from), forward: [], flipped: false };
}

export interface Move {
  history: JumpHistory;
  /** Where to go, or null if there's nowhere to go. */
  target: Place | null;
}

export function back(h: JumpHistory, current: Place): Move {
  const target = h.back.at(-1);
  if (!target) return { history: h, target: null };
  return {
    history: { back: h.back.slice(0, -1), forward: push(h.forward, current), flipped: true },
    target,
  };
}

export function forward(h: JumpHistory, current: Place): Move {
  const target = h.forward.at(-1);
  if (!target) return { history: h, target: null };
  return {
    history: { back: push(h.back, current), forward: h.forward.slice(0, -1), flipped: false },
    target,
  };
}

/** ↩ Return: back, or forward right after a Return (flip between two places). */
export function returnToggle(h: JumpHistory, current: Place): Move {
  return h.flipped && h.forward.length > 0 ? forward(h, current) : back(h, current);
}

/** Whether ↩ Return would go anywhere. */
export function canReturn(h: JumpHistory): boolean {
  return h.flipped && h.forward.length > 0 ? true : h.back.length > 0;
}
