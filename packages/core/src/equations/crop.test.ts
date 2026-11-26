import { describe, expect, it } from 'vitest';
import { cropRequest, MAX_ZOOMED_CROP_DPR } from './crop.ts';

const entry = {
  label: '4.43',
  page: 7,
  bbox: [200, 300, 500, 330] as [number, number, number, number],
  confidence: 1,
};

describe('cropRequest', () => {
  it('renders the page at 1.5 CSS px/pt × DPR and clips the padded equation box', () => {
    expect(cropRequest(entry, 612, 792, 2)).toEqual({
      page: 7,
      width: 1836,
      clip: { x: 588, y: 888, width: 924, height: 114 },
      scale: 3,
    });
  });

  it('caps DPR at 2 and never goes below 1', () => {
    expect(cropRequest(entry, 612, 792, 3).scale).toBe(3);
    expect(cropRequest(entry, 612, 792, 0.5).scale).toBe(1.5);
  });

  it('an enlarged crop may render past 2× (it is small; pages stay at 2×)', () => {
    // Tablet sheet: 1.5 DPR × 2.5 zoom.
    expect(cropRequest(entry, 612, 792, 3.75, MAX_ZOOMED_CROP_DPR).scale).toBeCloseTo(5.625);
    expect(cropRequest(entry, 612, 792, 9, MAX_ZOOMED_CROP_DPR).scale).toBe(
      1.5 * MAX_ZOOMED_CROP_DPR,
    );
    expect(cropRequest(entry, 612, 792, 9).scale).toBe(3); // default cap unchanged
  });

  it('clamps the clip to the page', () => {
    const edge = { ...entry, bbox: [0, 0, 612, 20] as [number, number, number, number] };
    const r = cropRequest(edge, 612, 792, 1);
    expect(r.clip.x).toBe(0);
    expect(r.clip.y).toBe(0);
    expect(r.clip.x + r.clip.width).toBe(918);
  });
});
