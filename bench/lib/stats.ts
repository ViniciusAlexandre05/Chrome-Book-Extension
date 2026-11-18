/** One frame at 60 Hz. */
export const FRAME_MS = 1000 / 60;

/** Nearest-rank percentile (0–100). NaN for no samples, so a missing measurement can't pass. */
export function percentile(values: readonly number[], p: number): number {
  if (p < 0 || p > 100) throw new RangeError(`percentile out of range: ${p}`);
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] ?? Number.NaN;
}

export interface FrameStats {
  frameCount: number;
  frameP50Ms: number;
  frameP95Ms: number;
  frameP99Ms: number;
  frameMaxMs: number;
  /** Frames that took longer than one and a half vsyncs, i.e. at least one vsync was missed. */
  droppedFrames: number;
}

/** Summarizes requestAnimationFrame deltas collected in the page. */
export function frameStats(deltas: readonly number[]): FrameStats {
  return {
    frameCount: deltas.length,
    frameP50Ms: percentile(deltas, 50),
    frameP95Ms: percentile(deltas, 95),
    frameP99Ms: percentile(deltas, 99),
    frameMaxMs: deltas.length ? Math.max(...deltas) : Number.NaN,
    droppedFrames: deltas.filter((d) => d > FRAME_MS * 1.5).length,
  };
}
