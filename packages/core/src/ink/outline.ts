import { getStroke, type StrokeOptions } from 'perfect-freehand';
import { POINT_STRIDE, type InkTool } from './stroke.ts';

/**
 * Stroke outlines (§5.2): the filled shape a stroke draws, from its points, with
 * `perfect-freehand`. Page space in, page space out, so one outline serves every zoom.
 * The wet preview and the dry layer use the same options, so a stroke doesn't jump on pen-up.
 */

export interface OutlineOptions {
  /** `ink.pressureCurve`: pressure is raised to this power (< 1 softer, > 1 firmer). */
  pressureCurve?: number;
  /** False while the stroke is still being written (its end isn't capped yet). */
  last?: boolean;
}

/**
 * Pen: pressure varies the width (a light touch is about half, a firm one 1.6×).
 * Highlighter: constant width, like a felt marker.
 * Low streamline: it trails the tip behind the pen, which reads as latency.
 */
const TOOL_OPTIONS: Record<InkTool, StrokeOptions> = {
  pen: { thinning: 0.6, smoothing: 0.5, streamline: 0.3 },
  highlighter: { thinning: 0, smoothing: 0.5, streamline: 0.3 },
};

/**
 * The outline polygon as flat `[x0, y0, x1, y1, …]`, empty for no points. `length` limits how
 * many floats of `points` (`[x, y, pressure]…`) are used, for growable input buffers.
 */
export function strokeOutline(
  tool: InkTool,
  width: number,
  points: Float32Array,
  options: OutlineOptions = {},
  length = points.length,
): Float32Array {
  const n = Math.floor(Math.min(length, points.length) / POINT_STRIDE);
  if (n === 0 || !(width > 0)) return new Float32Array(0);
  const curve = options.pressureCurve ?? 1;
  const input: [number, number, number][] = new Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * POINT_STRIDE;
    const p = Math.min(1, Math.max(0, points[o + 2] ?? 0.5));
    input[i] = [points[o] ?? 0, points[o + 1] ?? 0, curve === 1 ? p : p ** curve];
  }
  const outline = getStroke(input, {
    ...TOOL_OPTIONS[tool],
    size: width,
    simulatePressure: false,
    last: options.last ?? true,
  });
  const out = new Float32Array(outline.length * 2);
  outline.forEach(([x, y], i) => {
    out[i * 2] = x;
    out[i * 2 + 1] = y;
  });
  return out;
}
