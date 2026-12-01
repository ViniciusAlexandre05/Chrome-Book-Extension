import { describe, expect, it } from 'vitest';
import { clampView, fitView, IMAGE_MAX_SCALE, zoomViewAt } from './image-view.ts';

const stage = { width: 800, height: 600 };

describe('image viewer math (T2.4.3c)', () => {
  it('fits a large image inside the stage, centered', () => {
    expect(fitView({ width: 1600, height: 600 }, stage)).toEqual({ scale: 0.5, x: 0, y: 150 });
  });

  it('never enlarges a small image to fit (shown at 100 %, centered)', () => {
    expect(fitView({ width: 200, height: 100 }, stage)).toEqual({ scale: 1, x: 300, y: 250 });
  });

  it('zooming keeps the point under the fingers still', () => {
    const nat = { width: 1600, height: 1200 };
    const v = fitView(nat, stage); // scale 0.5, at 0,0
    const z = zoomViewAt(v, 2, { x: 200, y: 100 }, nat, stage);
    expect(z.scale).toBe(1);
    // The image point under (200, 100) was (400, 200); it stays there.
    expect((200 - z.x) / z.scale).toBeCloseTo(400);
    expect((100 - z.y) / z.scale).toBeCloseTo(200);
  });

  it('zoom is limited between the fit scale and the maximum', () => {
    const nat = { width: 1600, height: 1200 };
    const v = fitView(nat, stage);
    expect(zoomViewAt(v, 0.1, { x: 0, y: 0 }, nat, stage)).toEqual(v);
    expect(zoomViewAt(v, 1000, { x: 400, y: 300 }, nat, stage).scale).toBe(IMAGE_MAX_SCALE);
  });

  it('panning keeps the image on screen; a smaller dimension stays centered', () => {
    const nat = { width: 1600, height: 1200 };
    expect(clampView({ scale: 1, x: 100, y: -5000 }, nat, stage)).toEqual({
      scale: 1,
      x: 0,
      y: 600 - 1200,
    });
    expect(clampView({ scale: 0.25, x: 77, y: 9 }, nat, stage)).toEqual({
      scale: 0.25,
      x: 200,
      y: 150,
    });
  });

  it('an empty image or stage does not divide by zero', () => {
    expect(fitView({ width: 0, height: 0 }, stage).scale).toBe(1);
    expect(Number.isFinite(fitView({ width: 10, height: 10 }, { width: 0, height: 0 }).scale)).toBe(
      true,
    );
  });
});
