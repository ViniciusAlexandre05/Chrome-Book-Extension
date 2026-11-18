import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_100,
  clampZoom,
  scrollLeftForZoom,
  stepZoom,
  visiblePageRect,
  wheelZoomFactor,
  zoomPercent,
} from './zoom.ts';

const pct = (p: number) => (p / 100) * ZOOM_100;

describe('zoom levels', () => {
  it('maps 100% to printed size at 96 dpi', () => {
    expect(zoomPercent(ZOOM_100)).toBe(100);
    expect(zoomPercent(pct(150))).toBe(150);
  });

  it('clamps to 25%–800% and repairs NaN', () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(100)).toBe(MAX_ZOOM);
    expect(clampZoom(Number.NaN)).toBe(ZOOM_100);
  });

  it('steps through presets, from any zoom', () => {
    expect(zoomPercent(stepZoom(pct(100), 1))).toBe(110);
    expect(zoomPercent(stepZoom(pct(100), -1))).toBe(90);
    expect(zoomPercent(stepZoom(pct(137), 1))).toBe(150); // fit-width zooms are arbitrary
    expect(zoomPercent(stepZoom(pct(137), -1))).toBe(125);
    expect(zoomPercent(stepZoom(pct(800), 1))).toBe(800);
    expect(zoomPercent(stepZoom(pct(25), -1))).toBe(25);
  });
});

describe('wheelZoomFactor', () => {
  it('zooms in for wheel up, out for wheel down, ~10% per notch', () => {
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1.1);
    expect(wheelZoomFactor(-100)).toBeLessThan(1.11);
    expect(wheelZoomFactor(100)).toBeLessThan(1);
  });

  it('is exactly reversible', () => {
    expect(wheelZoomFactor(-37) * wheelZoomFactor(37)).toBeCloseTo(1, 12);
  });

  it('handles line and page delta modes', () => {
    expect(wheelZoomFactor(-1, 1)).toBeCloseTo(wheelZoomFactor(-16));
    expect(wheelZoomFactor(-1, 2)).toBeCloseTo(wheelZoomFactor(-400));
  });
});

describe('scrollLeftForZoom', () => {
  it('keeps the point under the pointer still', () => {
    // Content doubles in width; pointer at x=300 over content x=500 (scrollLeft 200).
    const left = scrollLeftForZoom(200, 1000, 2000, 300, 800);
    expect(left + 300).toBe(1000); // content x 500 → 1000 after doubling
  });

  it('clamps to the scrollable range and resets when everything fits', () => {
    expect(scrollLeftForZoom(0, 1000, 2000, 0, 800)).toBe(0);
    expect(scrollLeftForZoom(900, 1000, 2000, 800, 800)).toBe(1200);
    expect(scrollLeftForZoom(500, 2000, 600, 100, 800)).toBe(0);
  });
});

describe('visiblePageRect', () => {
  const page = { x: 100, y: 1000, width: 2000, height: 2600 };

  it('returns the on-screen part of the page in page coordinates, with a margin', () => {
    const viewport = { x: 600, y: 1500, width: 800, height: 600 };
    expect(visiblePageRect(page, viewport, 0)).toEqual({ x: 500, y: 500, width: 800, height: 600 });
    expect(visiblePageRect(page, viewport, 50)).toEqual({
      x: 450,
      y: 450,
      width: 900,
      height: 700,
    });
  });

  it('clamps to the page edges', () => {
    const viewport = { x: 0, y: 900, width: 800, height: 600 };
    expect(visiblePageRect(page, viewport, 0)).toEqual({ x: 0, y: 0, width: 700, height: 500 });
  });

  it('is null when the page is off screen', () => {
    expect(visiblePageRect(page, { x: 0, y: 0, width: 800, height: 600 }, 0)).toBeNull();
  });
});
