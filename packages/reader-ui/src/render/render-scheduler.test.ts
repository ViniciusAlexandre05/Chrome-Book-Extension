import { describe, expect, it } from 'vitest';
import { PRIORITY, type WantedRender } from '@reader/core';
import { RenderScheduler, type RenderBackend } from './render-scheduler';

interface FakeBitmap {
  width: number;
  height: number;
  closed: boolean;
  close(): void;
}

/** A backend whose renders finish when the test says so. */
function fakeBackend() {
  const pending: {
    page: number;
    width: number;
    signal: AbortSignal;
    clip: { x: number; y: number; width: number; height: number } | undefined;
    resolve: () => void;
    reject: (e: unknown) => void;
  }[] = [];
  const cleaned: number[] = [];
  const bitmaps: FakeBitmap[] = [];
  const backend: RenderBackend = {
    render(page, width, signal, clip) {
      return new Promise((resolve, reject) => {
        pending.push({
          page,
          width,
          signal,
          clip,
          resolve: () => {
            // Pages are 1.25 × as tall as wide: a 100-wide bitmap is 12,500 px.
            const b: FakeBitmap = {
              width,
              height: width * 1.25,
              closed: false,
              close() {
                this.closed = true;
              },
            };
            bitmaps.push(b);
            resolve(b as unknown as ImageBitmap);
          },
          reject,
        });
      });
    },
    cleanupPage: (page) => cleaned.push(page),
  };
  const finish = async (page: number) => {
    const i = pending.findIndex((p) => p.page === page);
    if (i < 0) throw new Error(`no pending render for page ${page}`);
    const [job] = pending.splice(i, 1);
    job!.resolve();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { backend, pending, cleaned, bitmaps, finish };
}

const want = (page: number, width = 100, priority: number = PRIORITY.visible): WantedRender =>
  ({ page, width, priority }) as WantedRender;
/** Budget in bytes for `n` bitmaps of width 100 (12,500 px each, 4 bytes per px). */
const bytesFor = (n: number) => n * 12_500 * 4;

describe('RenderScheduler', () => {
  it('runs at most two renders at once, in the order wanted', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(10));
    s.setWanted([want(5), want(6), want(7)]);
    expect(f.pending.map((p) => p.page)).toEqual([5, 6]);
    await f.finish(5);
    expect(f.pending.map((p) => p.page)).toEqual([6, 7]);
  });

  it('cancels renders that are no longer wanted', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(10));
    s.setWanted([want(1), want(2)]);
    const [first] = f.pending;
    s.setWanted([want(2), want(3)]);
    expect(first!.signal.aborted).toBe(true);
    expect(f.pending.map((p) => p.page)).toContain(3);
  });

  it('caches finished renders, notifies, and serves the best width', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(10));
    const ready: string[] = [];
    s.onReady((p, w) => ready.push(`${p}@${w}`));
    s.setWanted([want(1, 100), want(1, 200)]);
    await f.finish(1);
    expect(ready).toEqual(['1@100']);
    expect(s.best(1, 100)?.width).toBe(100);
    expect(s.best(1, 400)?.width).toBe(100); // a smaller preview beats a blank
    await f.finish(1);
    expect(s.best(1, 150)?.width).toBe(200); // smallest larger one
    expect(s.best(2, 100)).toBeNull();
  });

  it('does not re-render what is cached', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(10));
    s.setWanted([want(1)]);
    await f.finish(1);
    s.setWanted([want(1)]);
    expect(f.pending).toHaveLength(0);
  });

  it('evicts unpinned bitmaps over budget, closing them and cleaning up the page', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(2));
    s.setWanted([want(1)]);
    await f.finish(1);
    s.setWanted([want(2)]);
    await f.finish(2);
    s.setWanted([want(3)]); // 1 and 2 no longer pinned; adding 3 exceeds 2 bitmaps
    await f.finish(3);
    expect(f.bitmaps[0]!.closed).toBe(true); // LRU: page 1 goes first
    expect(f.cleaned).toEqual([1]);
    expect(s.best(1, 100)).toBeNull();
    expect(s.best(3, 100)).not.toBeNull();
  });

  it('counts on-screen canvases against the budget', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(3));
    s.setWanted([want(1)]);
    await f.finish(1);
    s.setWanted([]);
    s.setExternalPixels(12_500 * 3); // the canvases alone fill the budget
    expect(f.bitmaps[0]!.closed).toBe(true);
    expect(s.cachedBytes()).toBe(0);
  });

  it('drops a render that finishes after it stopped being wanted', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(10));
    s.setWanted([want(1)]);
    const job = f.pending[0]!;
    s.setWanted([]);
    job.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(f.bitmaps[0]!.closed).toBe(true);
    expect(s.best(1, 100)).toBeNull();
  });

  it('reports render failures (a few times, not in a loop) and keeps going', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(10));
    const errors: unknown[] = [];
    s.onError = (e) => errors.push(e);
    s.setWanted([want(1), want(2)]);
    f.pending.shift()!.reject(new Error('broken page'));
    await Promise.resolve();
    await Promise.resolve();
    expect(errors).toHaveLength(1);
    await f.finish(2);
    expect(s.best(2, 100)).not.toBeNull();
  });

  it('destroy aborts work and frees every bitmap', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(10));
    s.setWanted([want(1), want(2)]);
    await f.finish(1);
    s.destroy();
    expect(f.pending[0]!.signal.aborted).toBe(true);
    expect(f.bitmaps.every((b) => b.closed)).toBe(true);
  });

  it('renders detail clips as separate entries, invisible to best(), cleaned up with the page', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(4));
    const clip = { x: 256, y: 0, width: 512, height: 256 };
    s.setWanted([{ page: 1, width: 100, priority: PRIORITY.visible, clip }]);
    expect(f.pending[0]!.clip).toEqual(clip);
    await f.finish(1);
    expect(s.detail(1, 100, clip)).not.toBeNull();
    expect(s.detail(1, 100, { ...clip, x: 0 })).toBeNull();
    expect(s.best(1, 100)).toBeNull(); // a tile never stands in for the whole page
    // Unpinned and pushed out: the page has nothing cached any more, so it's cleaned up.
    s.setWanted([want(2), want(3), want(4), want(5)]);
    for (const p of [2, 3]) await f.finish(p);
    for (const p of [4, 5]) await f.finish(p);
    expect(s.detail(1, 100, clip)).toBeNull();
    expect(f.cleaned).toContain(1);
  });
});

describe('RenderScheduler: extra channels', () => {
  it('keeps extra renders across setWanted and merges them by priority', async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(10));
    s.setWanted([want(1), want(2)]);
    s.setExtra('popup', [want(9, 100, PRIORITY.crop)]);
    expect(f.pending.map((p) => p.page)).toEqual([1, 2]); // visible first
    await f.finish(1);
    await f.finish(2);
    expect(f.pending.map((p) => p.page)).toEqual([9]);
    s.setWanted([want(3)]); // a new frame doesn't drop the popup's render
    expect(f.pending.map((p) => p.page)).toEqual([9, 3]);
    await f.finish(9);
    expect(s.exact(9, 100)).not.toBeNull();
    s.setExtra('popup', []);
  });
});

describe('RenderScheduler: several scrollers (split panes)', () => {
  it("keeps each pane's renders across the other's frames", async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(10));
    s.setWanted([want(1), want(2)], 'pane-a');
    s.setWanted([want(50)], 'pane-b');
    expect(f.pending.map((p) => p.page)).toEqual([1, 2]); // two at a time
    await f.finish(1);
    expect(f.pending.map((p) => p.page)).toEqual([2, 50]);
    s.setWanted([want(1)], 'pane-a'); // A's next frame doesn't drop B's render
    expect(f.pending.some((p) => p.page === 50 && !p.signal.aborted)).toBe(true);
    s.setWanted([], 'pane-b'); // B closed: its render is cancelled
    expect(f.pending.find((p) => p.page === 50)?.signal.aborted).toBe(true);
  });

  it("sums the panes' canvases against the budget", async () => {
    const f = fakeBackend();
    const s = new RenderScheduler(f.backend, bytesFor(3));
    s.setWanted([want(1)]);
    await f.finish(1);
    s.setWanted([]);
    s.setExternalPixels(12_500, 'pane-a');
    s.setExternalPixels(12_500, 'pane-b');
    expect(f.bitmaps[0]!.closed).toBe(false); // 1 + 1 + 1 bitmap = the budget
    s.setExternalPixels(12_500 * 2, 'pane-b');
    expect(f.bitmaps[0]!.closed).toBe(true);
    s.setExternalPixels(0, 'pane-b'); // pane closed
    expect(s.cachedBytes()).toBe(0);
  });
});
