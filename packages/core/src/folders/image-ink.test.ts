import { describe, expect, it } from 'vitest';
import { IMAGE_INK_WIDTH, imageInkScale, imageInkSize } from './image-ink.ts';

describe('image ink space', () => {
  it('scales any image to the same width, keeping its shape', () => {
    expect(imageInkSize({ width: 4000, height: 3000 })).toEqual([IMAGE_INK_WIDTH, 446.25]);
    expect(imageInkSize({ width: 595, height: 100 })).toEqual([595, 100]);
    expect(imageInkScale(1190)).toBe(0.5);
  });
  it('an image with no width has no ink space', () => {
    expect(imageInkScale(0)).toBe(0);
    expect(imageInkSize({ width: 0, height: 10 })).toEqual([IMAGE_INK_WIDTH, 0]);
  });
});
