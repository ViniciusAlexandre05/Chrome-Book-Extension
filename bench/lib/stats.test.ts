import { describe, expect, it } from 'vitest';
import { frameStats, percentile } from './stats.ts';

describe('percentile', () => {
  it('uses nearest-rank on the sorted values', () => {
    const v = [5, 1, 4, 2, 3];
    expect(percentile(v, 0)).toBe(1);
    expect(percentile(v, 50)).toBe(3);
    expect(percentile(v, 95)).toBe(5);
    expect(percentile(v, 100)).toBe(5);
  });

  it('does not reorder the input', () => {
    const v = [3, 1, 2];
    percentile(v, 50);
    expect(v).toEqual([3, 1, 2]);
  });

  it('returns NaN for no samples, so a missing measurement fails its budget', () => {
    expect(percentile([], 95)).toBeNaN();
  });

  it('rejects out-of-range percentiles', () => {
    expect(() => percentile([1], -1)).toThrow(RangeError);
    expect(() => percentile([1], 101)).toThrow(RangeError);
  });
});

describe('frameStats', () => {
  it('summarizes rAF deltas', () => {
    const deltas = [...Array.from({ length: 98 }, () => 16.7), 40, 60];
    const s = frameStats(deltas);
    expect(s.frameCount).toBe(100);
    expect(s.frameP50Ms).toBeCloseTo(16.7);
    expect(s.frameP99Ms).toBe(40); // nearest rank: the 99th of 100 samples

    expect(s.frameMaxMs).toBe(60);
    // A frame counts as dropped above 1.5 × 16.7 ms (one missed vsync).
    expect(s.droppedFrames).toBe(2);
  });

  it('reports NaN percentiles when nothing was sampled', () => {
    const s = frameStats([]);
    expect(s.frameCount).toBe(0);
    expect(s.frameP95Ms).toBeNaN();
  });
});
