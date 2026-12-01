import { simplifyStroke } from './simplify.ts';
import type { InkStroke } from './stroke.ts';

/**
 * Synthetic pen strokes for ink tests and micro-benchmarks (not shipped code paths).
 *
 * Pen-like sampling: ~120 Hz samples at writing speed are 0.2–0.8 pt apart, and the direction
 * changes slowly between samples (curves of letters, not noise).
 */
export function handwriting(seed: number, n: number, curl: number, x = 100, y = 100): Float32Array {
  let r = seed >>> 0 || 1;
  const rand = () => {
    r ^= r << 13;
    r ^= r >>> 17;
    r ^= r << 5;
    return (r >>> 0) / 0xffffffff;
  };
  const out = [x, y, 0.5];
  let a = rand() * Math.PI * 2;
  let turn = curl;
  for (let i = 1; i < n; i++) {
    if (rand() < 0.05) turn = (rand() * 2 - 1) * curl; // the next part of a letter
    a += turn;
    const len = 0.2 + rand() * 0.6;
    x += Math.cos(a) * len;
    y += Math.sin(a) * len;
    out.push(x, y, 0.4 + rand() * 0.2);
  }
  return Float32Array.from(out);
}

/**
 * A densely written page for storage and scroll stress tests: 60 handwriting strokes of 150 pen
 * samples (~1.2 s of writing each; every tenth a highlighter), thinned on commit like every
 * stroke (§5.1). Fits a letter page.
 */
export function denseInkPage(seed: number): InkStroke[] {
  return Array.from({ length: 60 }, (_, i) => ({
    tool: i % 10 === 9 ? ('highlighter' as const) : ('pen' as const),
    slot: i % 4,
    width: i % 10 === 9 ? 12 : 1,
    points: simplifyStroke(
      handwriting(seed * 100 + i + 1, 150, 0.15, 50 + (i % 6) * 80, 60 + Math.floor(i / 6) * 60),
    ),
  }));
}
