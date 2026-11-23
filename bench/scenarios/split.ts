import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import type { Scenario } from '../lib/context.ts';

/**
 * §4, T1.4.1: two panes of the 1,000-page book (side by side) scrolling at the same time, one
 * from the start and one from the middle, sharing one render cache: 3 s at 800 px/s, then 3 s at
 * 4,000 px/s. Frames and long tasks are budgeted during the scrolling; heap at the end.
 *
 * The switch to two panes is reported, not budgeted: its first frame takes ~55 ms here because
 * headless Chrome rasterizes the new and resized canvases on a software GPU, and Playwright's
 * input dispatch waits for that frame inside the click's task, which then shows up as a long
 * task although no script runs (traced, T1.4.1; see docs/decisions.md).
 */
export const scrollSplit2: Scenario = {
  name: 'scroll-split-2',
  description: 'Two panes scrolling together (start and middle of the book), 800 then 4,000 px/s',
  async run(ctx) {
    await servePdf(ctx.page, 'long-book');
    await ctx.page.goto(`${ctx.baseUrl}?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
    await ctx.markTime('first-page-rendered');
    await ctx.markTime('book-settled', 30_000);
    // From the click event to the next frame (the switch's first frame), measured in the page.
    await ctx.page.evaluate(() => {
      type Host = {
        addEventListener(t: string, f: () => void, o: object): void;
        requestAnimationFrame(cb: () => void): number;
        __switchFrame?: Promise<number>;
      };
      const g = globalThis as unknown as Host;
      g.__switchFrame = new Promise((resolve) => {
        g.addEventListener(
          'click',
          () => {
            const start = performance.now();
            g.requestAnimationFrame(() => resolve(performance.now() - start));
          },
          { capture: true, once: true },
        );
      });
    });
    await ctx.page.getByRole('button', { name: 'Two panes side by side' }).click();
    const switchFrameMs = await ctx.page.evaluate(
      () => (globalThis as unknown as { __switchFrame: Promise<number> }).__switchFrame,
    );
    await ctx.page.getByLabel('Pages, pane 2', { exact: true }).waitFor();
    // Pane 2 to the middle of the book, and let both settle.
    await ctx.page.evaluate(() => {
      type El = { scrollTop: number; scrollHeight: number };
      const doc = (
        globalThis as unknown as { document: { querySelectorAll(s: string): ArrayLike<El> } }
      ).document;
      const panes = doc.querySelectorAll('.page-scroller');
      const second = panes[1];
      if (!second) throw new Error('no second pane');
      second.scrollTop = second.scrollHeight / 2;
    });
    await ctx.page.waitForTimeout(1500);
    const scrollStart = await ctx.page.evaluate(() => performance.now());
    let maxNodes = 0;
    const frames = await ctx.measureFrames(async () => {
      maxNodes = await ctx.page.evaluate(async () => {
        type El = { scrollTop: number };
        const doc = (
          globalThis as unknown as {
            document: {
              querySelectorAll(s: string): ArrayLike<El> & { length: number };
            };
          }
        ).document;
        const raf = (
          globalThis as unknown as { requestAnimationFrame(cb: (t: number) => void): number }
        ).requestAnimationFrame;
        const panes = Array.from(doc.querySelectorAll('.page-scroller'));
        let nodes = 0;
        const run = (pxPerSec: number, ms: number) =>
          new Promise<void>((resolve) => {
            const start = performance.now();
            let last = start;
            const step = (t: number) => {
              for (const p of panes) p.scrollTop += (pxPerSec * (t - last)) / 1000;
              last = t;
              nodes = Math.max(nodes, doc.querySelectorAll('.page-scroller__page').length);
              if (t - start < ms) raf(step);
              else resolve();
            };
            raf(step);
          });
        await run(800, 3000);
        await run(4000, 3000);
        return nodes;
      });
    });
    await ctx.page.waitForTimeout(1500);
    return {
      ...frames,
      ...(await ctx.longTasks(scrollStart)),
      switchFrameMs,
      heapUsedMB: await ctx.heapUsedMB(),
      pageNodesMax: maxNodes,
    };
  },
};
