/**
 * Runs inside the page (via `addInitScript`), before any app code. It must be self-contained:
 * Playwright serializes the function's source, so it can't close over imports.
 * Typed against `globalThis` because the root tsconfig has no DOM lib.
 */
export interface ProbeState {
  frames: number[];
  sampling: boolean;
  longTasks: { start: number; duration: number }[];
}

export function installProbe(): void {
  type RafHost = { requestAnimationFrame(cb: (t: number) => void): number };
  type ObserverCtor = new (cb: (list: { getEntries(): unknown[] }) => void) => {
    observe(o: { type: string; buffered?: boolean }): void;
  };
  const g = globalThis as unknown as RafHost & {
    __bench?: ProbeState;
    PerformanceObserver?: ObserverCtor;
  };
  const state: ProbeState = { frames: [], sampling: false, longTasks: [] };
  g.__bench = state;

  let last = -1;
  const tick = (t: number) => {
    if (state.sampling && last >= 0) state.frames.push(t - last);
    last = state.sampling ? t : -1;
    g.requestAnimationFrame(tick);
  };
  g.requestAnimationFrame(tick);

  // Long tasks are ≥ 50 ms by definition (PLAN.md §10.2: "none over 50 ms").
  if (g.PerformanceObserver) {
    new g.PerformanceObserver((list) => {
      for (const e of list.getEntries() as { startTime: number; duration: number }[]) {
        state.longTasks.push({ start: e.startTime, duration: e.duration });
      }
    }).observe({ type: 'longtask', buffered: true });
  }
}
