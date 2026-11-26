import { POINT_STRIDE } from './stroke.ts';

/** Ramer–Douglas–Peucker tolerance on pen-up, in page points (§5.1). */
export const SIMPLIFY_TOLERANCE = 0.3;

/** Distance from (px, py) to the segment (ax, ay)–(bx, by). */
export function segmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Ramer–Douglas–Peucker on x/y; kept points keep their pressure. Every dropped point lies within
 * `tolerance` of the segment between the kept points around it. Iterative (an explicit stack), so
 * a very long stroke can't overflow the call stack.
 */
export function simplifyStroke(points: Float32Array, tolerance = SIMPLIFY_TOLERANCE): Float32Array {
  const keep = simplifyMask(points, tolerance);
  const n = keep.length;
  let m = 0;
  for (let i = 0; i < n; i++) m += keep[i] ?? 0;
  if (m === n) return points.slice();
  const out = new Float32Array(m * POINT_STRIDE);
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue;
    out.set(points.subarray(i * POINT_STRIDE, (i + 1) * POINT_STRIDE), j);
    j += POINT_STRIDE;
  }
  return out;
}

/** `simplifyStroke`'s choice as a mask over the points: 1 = kept. */
export function simplifyMask(points: Float32Array, tolerance = SIMPLIFY_TOLERANCE): Uint8Array {
  if (points.length % POINT_STRIDE !== 0) {
    throw new RangeError(`stroke points must be [x, y, pressure] triples, got ${points.length}`);
  }
  const n = points.length / POINT_STRIDE;
  if (n <= 2) return new Uint8Array(n).fill(1);
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [0, n - 1];
  const x = (i: number) => points[i * POINT_STRIDE] ?? 0;
  const y = (i: number) => points[i * POINT_STRIDE + 1] ?? 0;
  while (stack.length > 0) {
    const b = stack.pop() ?? 0;
    const a = stack.pop() ?? 0;
    let worst = -1;
    let worstD = tolerance;
    const ax = x(a);
    const ay = y(a);
    const bx = x(b);
    const by = y(b);
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance(x(i), y(i), ax, ay, bx, by);
      if (d > worstD) {
        worstD = d;
        worst = i;
      }
    }
    if (worst < 0) continue;
    keep[worst] = 1;
    stack.push(a, worst, worst, b);
  }
  return keep;
}
