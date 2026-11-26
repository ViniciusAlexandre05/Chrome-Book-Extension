import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { simplifyMask, simplifyStroke, SIMPLIFY_TOLERANCE, segmentDistance } from './simplify.ts';
import { POINT_STRIDE } from './stroke.ts';
import { handwriting } from './test-strokes.ts';

function pts(...xy: [number, number][]): Float32Array {
  return Float32Array.from(xy.flatMap(([x, y]) => [x, y, 0.5]));
}

/** Random walk that looks like handwriting: smooth turns, small steps, pressure drift. */
const strokeArb = fc
  .record({
    x: fc.double({ min: 0, max: 600, noNaN: true }),
    y: fc.double({ min: 0, max: 800, noNaN: true }),
    steps: fc.array(
      fc.record({
        turn: fc.double({ min: -0.6, max: 0.6, noNaN: true }),
        len: fc.double({ min: 0, max: 3, noNaN: true }),
        dp: fc.double({ min: -0.05, max: 0.05, noNaN: true }),
      }),
      { minLength: 0, maxLength: 300 },
    ),
  })
  .map(({ x, y, steps }) => {
    const out = [x, y, 0.5];
    let a = 0;
    let p = 0.5;
    for (const s of steps) {
      a += s.turn;
      p = Math.min(1, Math.max(0, p + s.dp));
      x += Math.cos(a) * s.len;
      y += Math.sin(a) * s.len;
      out.push(x, y, p);
    }
    return Float32Array.from(out);
  });

const handwritingArb = fc
  .record({
    x: fc.double({ min: 0, max: 600, noNaN: true }),
    y: fc.double({ min: 0, max: 800, noNaN: true }),
    n: fc.integer({ min: 10, max: 300 }),
    curl: fc.double({ min: 0.02, max: 0.15, noNaN: true }),
    seed: fc.integer(),
  })
  .map(({ x, y, n, curl, seed }) => handwriting(seed, n, curl, x, y));

describe('simplifyStroke', () => {
  it('keeps short strokes unchanged', () => {
    expect(simplifyStroke(new Float32Array(0))).toEqual(new Float32Array(0));
    const one = pts([1, 2]);
    expect(simplifyStroke(one)).toEqual(one);
    const two = pts([1, 2], [3, 4]);
    expect(simplifyStroke(two)).toEqual(two);
  });

  it('drops points on a straight line and keeps the corners', () => {
    const line = pts([0, 0], [1, 0], [2, 0.1], [3, 0], [4, 0], [4, 1], [4, 2], [4, 3]);
    expect(Array.from(simplifyStroke(line))).toEqual(Array.from(pts([0, 0], [4, 0], [4, 3])));
  });

  it('keeps the pressure of kept points', () => {
    const s = Float32Array.from([0, 0, 0.1, 1, 0, 0.2, 2, 5, 0.9, 3, 0, 0.4]);
    const out = simplifyStroke(s);
    expect(Array.from(out)).toEqual(Array.from(s));
    const flat = Float32Array.from([0, 0, 0.1, 1, 0, 0.2, 2, 0, 0.3]);
    expect(Array.from(simplifyStroke(flat))).toEqual([0, 0, 0.1, 2, 0, 0.3].map(Math.fround));
  });

  it('handles a closed loop (first point = last point)', () => {
    const loop = pts([0, 0], [10, 0], [10, 10], [0, 10], [0, 0]);
    expect(Array.from(simplifyStroke(loop))).toEqual(Array.from(loop));
  });

  it('survives very long strokes without recursion', () => {
    const n = 200_000;
    const s = new Float32Array(n * POINT_STRIDE);
    for (let i = 0; i < n; i++) {
      s[i * 3] = i * 0.01;
      s[i * 3 + 1] = Math.sin(i / 1000) * 50;
      s[i * 3 + 2] = 0.5;
    }
    const out = simplifyStroke(s);
    expect(out.length / POINT_STRIDE).toBeLessThan(n / 10);
  });

  it('removes most points of typical handwriting', () => {
    let before = 0;
    let after = 0;
    fc.assert(
      fc.property(handwritingArb, (s) => {
        before += s.length;
        after += simplifyStroke(s).length;
      }),
      { seed: 7, numRuns: 200 },
    );
    expect(after / before).toBeLessThan(0.6);
  });

  it('property: every dropped point stays within the tolerance of the simplified line', () => {
    fc.assert(
      fc.property(strokeArb, fc.double({ min: 0.05, max: 2, noNaN: true }), (s, tol) => {
        const mask = simplifyMask(s, tol);
        const n = s.length / POINT_STRIDE;
        const kept = [...mask.keys()].filter((i) => mask[i]);
        if (n === 0) return kept.length === 0;
        expect(kept[0]).toBe(0);
        expect(kept[kept.length - 1]).toBe(n - 1);
        // simplifyStroke returns exactly the kept points.
        expect(Array.from(simplifyStroke(s, tol))).toEqual(
          kept.flatMap((i) => Array.from(s.subarray(i * 3, i * 3 + 3))),
        );
        for (let k = 0; k + 1 < kept.length; k++) {
          const a = kept[k] ?? 0;
          const b = kept[k + 1] ?? 0;
          for (let i = a + 1; i < b; i++) {
            const d = segmentDistance(
              s[i * 3] ?? 0,
              s[i * 3 + 1] ?? 0,
              s[a * 3] ?? 0,
              s[a * 3 + 1] ?? 0,
              s[b * 3] ?? 0,
              s[b * 3 + 1] ?? 0,
            );
            expect(d).toBeLessThanOrEqual(tol + 1e-6);
          }
        }
        return true;
      }),
      { numRuns: 300 },
    );
  });

  it('uses 0.3 pt by default', () => {
    expect(SIMPLIFY_TOLERANCE).toBe(0.3);
    const s = pts([0, 0], [5, 0.29], [10, 0]);
    expect(simplifyStroke(s).length).toBe(6);
    const t = pts([0, 0], [5, 0.31], [10, 0]);
    expect(simplifyStroke(t).length).toBe(9);
  });

  it('rejects a malformed point array', () => {
    expect(() => simplifyStroke(new Float32Array(4))).toThrow(RangeError);
  });
});

describe('segmentDistance', () => {
  it('measures to the segment, not the infinite line', () => {
    expect(segmentDistance(5, 3, 0, 0, 10, 0)).toBeCloseTo(3);
    expect(segmentDistance(13, 4, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(segmentDistance(-3, 4, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(segmentDistance(3, 4, 0, 0, 0, 0)).toBeCloseTo(5); // degenerate segment
  });
});
