import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_IMAGE,
  applyPageFilter,
  pageFilterSpec,
  sharpenKernel,
} from './page-filter.ts';
import { pageRecolorMatrix } from './page-recolor.ts';

const recolor = pageRecolorMatrix('#1f1f1f', '#faf8f3');

describe('pageFilterSpec', () => {
  it('is null with no recolor and no adjustment (pages draw unfiltered)', () => {
    expect(pageFilterSpec(null, DEFAULT_PAGE_IMAGE)).toBeNull();
  });

  it('is only the recolor stage with default adjustments', () => {
    const spec = pageFilterSpec(recolor, DEFAULT_PAGE_IMAGE);
    expect(spec?.recolor).toEqual(recolor);
    expect(spec?.adjust).toBeNull();
    expect(spec?.gamma).toBeNull();
    expect(spec?.sharpen).toBeNull();
  });

  it('applies adjustments even with original colors', () => {
    const spec = pageFilterSpec(null, { ...DEFAULT_PAGE_IMAGE, gamma: 1.6 });
    expect(spec?.gamma).toBe(1.6);
    expect(spec?.recolor).toBeNull();
  });

  it('keys on every parameter (cached crops must redraw when any changes)', () => {
    const keys = new Set(
      [
        pageFilterSpec(recolor, DEFAULT_PAGE_IMAGE),
        pageFilterSpec(recolor, { ...DEFAULT_PAGE_IMAGE, brightness: 1.1 }),
        pageFilterSpec(recolor, { ...DEFAULT_PAGE_IMAGE, contrast: 1.2 }),
        pageFilterSpec(recolor, { ...DEFAULT_PAGE_IMAGE, gamma: 1.4 }),
        pageFilterSpec(recolor, { ...DEFAULT_PAGE_IMAGE, sharpen: 0.5 }),
        pageFilterSpec(null, { ...DEFAULT_PAGE_IMAGE, sharpen: 0.5 }),
      ].map((s) => s?.key),
    );
    expect(keys.size).toBe(6);
  });

  it('clamps out-of-range values instead of producing a broken filter', () => {
    const spec = pageFilterSpec(null, { brightness: 9, contrast: -1, gamma: 0, sharpen: 5 });
    expect(spec?.gamma).toBeGreaterThan(0);
    expect(spec?.sharpen?.[4]).toBeLessThanOrEqual(5);
    for (const v of spec?.adjust ?? []) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('applyPageFilter (the chain as the GPU applies it, minus sharpening)', () => {
  it('leaves colors alone when nothing is set', () => {
    expect(applyPageFilter(null, [120, 60, 200])).toEqual([120, 60, 200]);
  });

  it('gamma above 1 darkens the mid-tones of anti-aliased text, keeps black and white', () => {
    const spec = pageFilterSpec(null, { ...DEFAULT_PAGE_IMAGE, gamma: 2 });
    expect(applyPageFilter(spec, [128, 128, 128])[0]).toBeLessThan(80);
    expect(applyPageFilter(spec, [0, 0, 0])).toEqual([0, 0, 0]);
    expect(applyPageFilter(spec, [255, 255, 255])).toEqual([255, 255, 255]);
  });

  it('contrast pushes grey away from the middle', () => {
    const spec = pageFilterSpec(null, { ...DEFAULT_PAGE_IMAGE, contrast: 1.5 });
    expect(applyPageFilter(spec, [100, 100, 100])[0]).toBeLessThan(100);
    expect(applyPageFilter(spec, [160, 160, 160])[0]).toBeGreaterThan(160);
  });

  it('brightness scales toward white or black', () => {
    const up = pageFilterSpec(null, { ...DEFAULT_PAGE_IMAGE, brightness: 1.2 });
    expect(applyPageFilter(up, [100, 100, 100])[0]).toBe(120);
  });

  it('adjusts before recoloring: darkened text still maps to the theme text color', () => {
    const spec = pageFilterSpec(recolor, { ...DEFAULT_PAGE_IMAGE, gamma: 2 });
    expect(applyPageFilter(spec, [0, 0, 0])).toEqual([0x1f, 0x1f, 0x1f]);
    expect(applyPageFilter(spec, [255, 255, 255])).toEqual([0xfa, 0xf8, 0xf3]);
  });
});

describe('sharpenKernel', () => {
  it('sums to 1 so flat areas keep their color', () => {
    for (const a of [0.1, 0.5, 1])
      expect(sharpenKernel(a).reduce((s, v) => s + v, 0)).toBeCloseTo(1);
  });

  it('is the identity at 0', () => {
    expect(sharpenKernel(0)).toEqual([0, 0, 0, 0, 1, 0, 0, 0, 0]);
  });
});
