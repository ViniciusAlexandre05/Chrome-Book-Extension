import { describe, expect, it } from 'vitest';
import { NO_CROP, type Crop } from '@reader/core';
import type { TrimMeasurer } from '../pdf/trim-measurer';
import type { RenderBackend } from '../render/render-scheduler';
import { outwardOrder, runAutoTrim, type ContentBoxes, type Crops } from './auto-trim';

describe('outwardOrder', () => {
  it('goes outward from the start page, covering every page once', () => {
    expect(outwardOrder(3, 7)).toEqual([3, 4, 2, 5, 1, 6, 0]);
    expect(outwardOrder(0, 4)).toEqual([0, 1, 2, 3]);
    expect(outwardOrder(99, 3)).toEqual([2, 1, 0]);
  });
});

/** Fake backend + measurer: page i's box is `boxOf(i)`; rendering is free. */
function fakes(boxOf: (page: number) => Crop | null) {
  const rendered: number[] = [];
  const backend: RenderBackend = {
    async render(page) {
      rendered.push(page);
      return { page } as unknown as ImageBitmap;
    },
    cleanupPage() {},
  };
  const measurer = {
    measure: async (b: ImageBitmap) => boxOf((b as unknown as { page: number }).page),
  } as unknown as TrimMeasurer;
  return { backend, measurer, rendered };
}

const body: Crop = [0.2, 0.1, 0.8, 0.9];

describe('runAutoTrim', () => {
  it('measures every page, reports crops, and saves the boxes', async () => {
    const { backend, measurer, rendered } = fakes(() => body);
    const crops: Crops[] = [];
    let saved: ContentBoxes = {};
    await runAutoTrim({
      backend,
      measurer,
      pageCount: 20,
      startPage: 10,
      initial: {},
      save: async (b) => void (saved = b),
      onCrops: (c) => crops.push(c),
      signal: new AbortController().signal,
    });
    expect(rendered).toHaveLength(20);
    expect(rendered[0]).toBe(10);
    expect(Object.keys(saved)).toHaveLength(20);
    expect(crops.at(-1)?.even[0]).toBeCloseTo(0.185);
    // Stable boxes: crops are reported once, not after every batch.
    expect(crops).toHaveLength(1);
  });

  it('applies cached boxes at once and only measures what is missing', async () => {
    const { backend, measurer, rendered } = fakes(() => body);
    const initial: ContentBoxes = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [i, body]),
    );
    const crops: Crops[] = [];
    await runAutoTrim({
      backend,
      measurer,
      pageCount: 10,
      startPage: 0,
      initial,
      save: async () => {},
      onCrops: (c) => crops.push(c),
      signal: new AbortController().signal,
    });
    expect(crops[0]?.even).not.toEqual(NO_CROP); // before measuring anything
    expect(rendered.sort()).toEqual([8, 9]);
  });

  it('saves the boxes as soon as they change the crop, not only every 50 pages', async () => {
    const { backend, measurer } = fakes(() => body);
    const saves: number[] = [];
    const crops: Crops[] = [];
    await runAutoTrim({
      backend,
      measurer,
      pageCount: 120,
      startPage: 0,
      initial: {},
      save: async (b) => void saves.push(Object.keys(b).length),
      onCrops: (c) => {
        crops.push(c);
      },
      signal: new AbortController().signal,
    });
    // First crop after 8 pages: saved then; later, every 50 unsaved pages and the rest at the end.
    expect(crops).toHaveLength(1);
    expect(saves).toEqual([8, 58, 108, 120]);
  });

  it('stops when aborted and skips pages that fail', async () => {
    const ac = new AbortController();
    const { measurer } = fakes(() => body);
    const rendered: number[] = [];
    const backend: RenderBackend = {
      async render(page) {
        rendered.push(page);
        if (page === 1) throw new Error('broken page');
        if (rendered.length === 4) ac.abort();
        return { page } as unknown as ImageBitmap;
      },
      cleanupPage() {},
    };
    await runAutoTrim({
      backend,
      measurer,
      pageCount: 50,
      startPage: 0,
      initial: {},
      save: async () => {},
      onCrops: () => {},
      signal: ac.signal,
    });
    expect(rendered).toEqual([0, 1, 2, 3]);
  });
});
