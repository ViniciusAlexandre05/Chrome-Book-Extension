import { describe, expect, it } from 'vitest';
import { moveEdge, type CropBox } from './TrimEditor';

const crop: CropBox = [0.1, 0.1, 0.9, 0.9];

describe('moveEdge', () => {
  it('moves one edge, leaving the others', () => {
    expect(moveEdge(crop, 'left', 0.2)).toEqual([0.2, 0.1, 0.9, 0.9]);
    expect(moveEdge(crop, 'bottom', 0.8)).toEqual([0.1, 0.1, 0.9, 0.8]);
  });

  it('keeps edges inside the page', () => {
    expect(moveEdge(crop, 'left', -0.3)[0]).toBe(0);
    expect(moveEdge(crop, 'right', 1.5)[2]).toBe(1);
  });

  it('never makes the crop smaller than 20% (edges stop, never cross)', () => {
    expect(moveEdge(crop, 'left', 0.95)).toEqual([0.7, 0.1, 0.9, 0.9]);
    const t = moveEdge(crop, 'top', 0.95);
    expect(t[3] - t[1]).toBeCloseTo(0.2);
  });
});
