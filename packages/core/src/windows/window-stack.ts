/**
 * Pinned equation windows (§13.2, T1.3.2) as a pure state machine: open (or raise), close, the
 * topmost first on Esc, drag and resize kept inside the viewport, and a cap on how many stay
 * open (the oldest closes). The UI renders it; storage saves it with the workspace.
 */
import type { EquationWindowState } from '../model/records.ts';

export interface Viewport {
  width: number;
  height: number;
}

export const MIN_WINDOW = { width: 180, height: 90 } as const;
/** Part of a window that must stay on screen when dragged (its title bar, mostly). */
const KEEP_VISIBLE = 48;

/** A window's identity: one window per equation definition. */
export const windowId = (w: Pick<EquationWindowState, 'label' | 'page'>) =>
  `${w.label}@${w.page ?? ''}`;

export interface WindowStack {
  /** Open windows, oldest first (`z` gives the stacking order). */
  windows: EquationWindowState[];
}

export const EMPTY_STACK: WindowStack = { windows: [] };

const topZ = (s: WindowStack) => s.windows.reduce((m, w) => Math.max(m, w.z), 0);

/** Size within limits, then position so at least a title bar's worth stays visible. */
export function clampWindow(w: EquationWindowState, vp: Viewport): EquationWindowState {
  const width = Math.min(Math.max(MIN_WINDOW.width, w.width), Math.max(MIN_WINDOW.width, vp.width));
  const height = Math.min(
    Math.max(MIN_WINDOW.height, w.height),
    Math.max(MIN_WINDOW.height, vp.height),
  );
  const x = Math.min(Math.max(KEEP_VISIBLE - width, w.x), vp.width - KEEP_VISIBLE);
  const y = Math.min(Math.max(0, w.y), vp.height - KEEP_VISIBLE);
  return { ...w, x, y, width, height };
}

/**
 * Opens a window (or raises it if this equation is already open). Over `max`, the oldest
 * windows close.
 */
export function pin(
  stack: WindowStack,
  w: Omit<EquationWindowState, 'z'>,
  vp: Viewport,
  max: number,
): WindowStack {
  const id = windowId(w);
  if (stack.windows.some((x) => windowId(x) === id)) return raise(stack, id);
  const opened = clampWindow({ ...w, z: topZ(stack) + 1 }, vp);
  const windows = [...stack.windows, opened];
  while (windows.length > Math.max(1, max)) windows.shift();
  return { windows };
}

export function raise(stack: WindowStack, id: string): WindowStack {
  const z = topZ(stack);
  return {
    windows: stack.windows.map((w) => (windowId(w) === id && w.z !== z ? { ...w, z: z + 1 } : w)),
  };
}

export function close(stack: WindowStack, id: string): WindowStack {
  return { windows: stack.windows.filter((w) => windowId(w) !== id) };
}

/** Esc: the window on top closes. */
export function closeTopmost(stack: WindowStack): WindowStack {
  if (stack.windows.length === 0) return stack;
  const z = topZ(stack);
  return { windows: stack.windows.filter((w) => w.z !== z) };
}

export function moveTo(
  stack: WindowStack,
  id: string,
  x: number,
  y: number,
  vp: Viewport,
): WindowStack {
  return {
    windows: stack.windows.map((w) => (windowId(w) === id ? clampWindow({ ...w, x, y }, vp) : w)),
  };
}

export function resizeTo(
  stack: WindowStack,
  id: string,
  width: number,
  height: number,
  vp: Viewport,
): WindowStack {
  return {
    windows: stack.windows.map((w) =>
      windowId(w) === id ? clampWindow({ ...w, width, height }, vp) : w,
    ),
  };
}

/** After the window (viewport) changed size: keep every window reachable. */
export function clampAll(stack: WindowStack, vp: Viewport): WindowStack {
  return { windows: stack.windows.map((w) => clampWindow(w, vp)) };
}

/** Restores saved windows: unknown or duplicate entries dropped, `z` renumbered, clamped. */
export function restore(saved: readonly unknown[], vp: Viewport, max: number): WindowStack {
  const seen = new Set<string>();
  const ok: EquationWindowState[] = [];
  for (const raw of saved) {
    if (!raw || typeof raw !== 'object') continue;
    const w = raw as Partial<EquationWindowState>;
    const nums = [w.x, w.y, w.width, w.height, w.z];
    const valid =
      typeof w.label === 'string' && nums.every((n) => typeof n === 'number' && Number.isFinite(n));
    if (!valid) continue;
    const win = w as EquationWindowState;
    if (seen.has(windowId(win))) continue;
    seen.add(windowId(win));
    ok.push(win);
  }
  const byZ = [...ok].sort((a, b) => a.z - b.z).slice(-Math.max(1, max));
  return { windows: byZ.map((w, i) => clampWindow({ ...w, z: i + 1 }, vp)) };
}
