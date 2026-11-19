import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import type { Scenario } from '../lib/context.ts';

/**
 * §4/§5.4: scroll the 1,000-page book continuously, at reading speed then a fast fling (which
 * exercises the low-res first stage), then jump to the end. Frame times are sampled during the
 * scrolling; heap after the end of the book has rendered.
 */
function scrollScenario(name: string, theme?: string): Scenario {
  return {
    name,
    description: `Scroll the 1,000-page book${theme ? ` in ${theme}` : ''}: 3 s at 800 px/s, 3 s at 4,000 px/s, jump to end`,
    async run(ctx) {
      await servePdf(ctx.page, 'long-book');
      const themeParam = theme ? `theme=${theme}&` : '';
      await ctx.page.goto(
        `${ctx.baseUrl}?${themeParam}file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`,
      );
      await ctx.markTime('first-page-rendered');
      await ctx.markTime('book-settled', 30_000); // page sizes measured: final layout
      let maxNodes = 0;
      const frames = await ctx.measureFrames(async () => {
        maxNodes = await ctx.page.evaluate(async () => {
          type El = { scrollTop: number; scrollHeight: number };
          const doc = (
            globalThis as unknown as {
              document: {
                querySelector(s: string): El | null;
                querySelectorAll(s: string): { length: number };
              };
            }
          ).document;
          const raf = (
            globalThis as unknown as { requestAnimationFrame(cb: (t: number) => void): number }
          ).requestAnimationFrame;
          const el = doc.querySelector('.page-scroller');
          if (!el) throw new Error('no scroller');
          let nodes = 0;
          const run = (pxPerSec: number, ms: number) =>
            new Promise<void>((resolve) => {
              const start = performance.now();
              let last = start;
              const step = (t: number) => {
                el.scrollTop += (pxPerSec * (t - last)) / 1000;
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
      // End of the book: jump there and let the full-quality pass finish.
      await ctx.page.evaluate(() => {
        const doc = (
          globalThis as unknown as {
            document: {
              querySelector(s: string): { scrollTop: number; scrollHeight: number } | null;
            };
          }
        ).document;
        const el = doc.querySelector('.page-scroller');
        if (el) el.scrollTop = el.scrollHeight;
      });
      await ctx.page.waitForTimeout(1500);
      return {
        ...frames,
        ...(await ctx.longTasks()),
        heapUsedMB: await ctx.heapUsedMB(),
        pageNodesMax: maxNodes,
      };
    },
  };
}

export const scroll1000 = scrollScenario('scroll-1000');
/** T1.1.6: the scroll budgets hold in the Night theme (recolor filter on every page draw). */
export const scroll1000Night = scrollScenario('scroll-1000-night', 'night');
