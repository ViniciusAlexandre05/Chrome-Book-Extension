import { describe, expect, it } from 'vitest';
import {
  MAX_BITMAP_PIXELS,
  PRIORITY,
  bestCachedWidth,
  parseRenderKey,
  snapClip,
  planRenders,
  renderKey,
  renderWidth,
  type PlanInput,
} from './render-plan.ts';

describe('renderWidth', () => {
  it('scales by DPR, capped at 2', () => {
    expect(renderWidth(800, 1.3, 1, 'full')).toBe(800);
    expect(renderWidth(800, 1.3, 2, 'full')).toBe(1600);
    expect(renderWidth(800, 1.3, 3, 'full')).toBe(1600);
    expect(renderWidth(800, 1.3, 0.5, 'full')).toBe(800); // never below 1×
  });

  it('halves for the low-res stage', () => {
    expect(renderWidth(800, 1.3, 2, 'low')).toBe(800);
  });

  it('caps total pixels at ~16 MP', () => {
    const w = renderWidth(5000, 1.294, 2, 'full');
    expect(w * w * 1.294).toBeLessThanOrEqual(MAX_BITMAP_PIXELS * 1.01);
    expect(w).toBeLessThan(10_000);
  });

  it('quantizes to 16 px so small layout changes reuse bitmaps', () => {
    expect(renderWidth(801, 1.3, 1, 'full')).toBe(800);
    expect(renderWidth(809, 1.3, 1, 'full') % 16).toBe(0);
    expect(renderWidth(1, 1.3, 1, 'full')).toBe(16);
  });
});

describe('planRenders', () => {
  const base: PlanInput = {
    first: 10,
    last: 11,
    count: 1000,
    direction: 1,
    fast: false,
    fullWidth: () => 1600,
    lowWidth: () => 800,
  };
  const pages = (input: PlanInput) => planRenders(input).map((r) => `${r.page}:${r.priority}`);

  it('orders visible, ahead (scroll direction), behind', () => {
    expect(pages(base)).toEqual(['10:0', '11:0', '12:1', '13:1', '9:2']);
    expect(pages({ ...base, direction: -1 })).toEqual(['10:0', '11:0', '9:1', '8:1', '12:2']);
  });

  it('treats standing still like reading downwards', () => {
    expect(pages({ ...base, direction: 0 })).toEqual(pages(base));
  });

  it('asks for low-res widths while scrolling fast', () => {
    const plan = planRenders({ ...base, fast: true });
    expect(plan.every((r) => r.width === 800)).toBe(true);
    expect(planRenders(base).every((r) => r.width === 1600)).toBe(true);
  });

  it('adds bookmarked pages at low res, last, without duplicates', () => {
    const plan = planRenders({ ...base, bookmarked: [500, 10, 500] });
    const firstBookmarked = plan.findIndex((r) => r.priority === PRIORITY.bookmarked);
    expect(plan.slice(firstBookmarked).every((r) => r.priority === PRIORITY.bookmarked)).toBe(true);
    expect(plan).toContainEqual({ page: 500, width: 800, priority: PRIORITY.bookmarked });
    // Page 10 is visible at full res; its low-res bookmarked render is a different size, kept.
    expect(plan.filter((r) => r.page === 10).map((r) => r.width)).toEqual([1600, 800]);
    expect(plan.filter((r) => r.page === 500)).toHaveLength(1);
  });

  it('clamps to the book', () => {
    expect(pages({ ...base, first: 0, last: 0, direction: -1 })).toEqual(['0:0', '1:2']);
    expect(pages({ ...base, first: 999, last: 999 })).toEqual(['999:0', '998:2']);
    expect(planRenders({ ...base, first: 0, last: -1 })).toEqual([]);
  });
});

describe('bestCachedWidth', () => {
  it('prefers exact, then the smallest larger, then the largest smaller', () => {
    expect(bestCachedWidth([800, 1600], 1600)).toBe(1600);
    expect(bestCachedWidth([800, 2400, 3200], 1600)).toBe(2400);
    expect(bestCachedWidth([400, 800], 1600)).toBe(800);
    expect(bestCachedWidth([], 1600)).toBeNull();
  });
});

describe('render keys', () => {
  it('round-trip, with and without a clip', () => {
    expect(parseRenderKey(renderKey(12, 1600))).toEqual({ page: 12, width: 1600, clipped: false });
    const clip = { x: 256, y: 512, width: 768, height: 512 };
    expect(renderKey(3, 6000, clip)).toBe('3@6000#256,512,768,512');
    expect(parseRenderKey(renderKey(3, 6000, clip))).toEqual({
      page: 3,
      width: 6000,
      clipped: true,
    });
    expect(parseRenderKey('x')).toBeNull();
  });
});

describe('snapClip', () => {
  it('grows the clip to a 256 px grid, clamped to the page', () => {
    expect(snapClip({ x: 300, y: 10, width: 500, height: 100 }, 6000, 8000)).toEqual({
      x: 256,
      y: 0,
      width: 768,
      height: 256,
    });
    expect(snapClip({ x: 5900, y: 7900, width: 200, height: 200 }, 6000, 8000)).toEqual({
      x: 5888,
      y: 7680,
      width: 112,
      height: 320,
    });
  });

  it('gives the same clip for a slightly shifted view (cache reuse)', () => {
    const a = snapClip({ x: 300, y: 300, width: 1000, height: 600 }, 6000, 8000);
    const b = snapClip({ x: 310, y: 290, width: 1000, height: 600 }, 6000, 8000);
    expect(a).toEqual(b);
  });
});
