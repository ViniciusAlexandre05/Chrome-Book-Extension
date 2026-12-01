import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import type { BenchContext, Scenario } from '../lib/context.ts';

/** Page time now, so long tasks can be counted from a phase's start. */
const now = (ctx: BenchContext) => ctx.page.evaluate(() => performance.now());

/**
 * Opens and closes the Appearance window 5 times, then goes to the Library and reopens the book,
 * sampling frames in each phase. Run once with Smooth transitions and once in Fast mode.
 */
async function phases(ctx: BenchContext, motion: 'full' | 'fast') {
  const { page } = ctx;
  await page.goto(
    `${ctx.baseUrl}?motion=${motion}&file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`,
  );
  await ctx.markTime('first-page-rendered');
  await page.waitForTimeout(1000); // first renders and indexing start settle

  const windowStart = await now(ctx);
  const windows = await ctx.measureFrames(async () => {
    for (let i = 0; i < 5; i++) {
      await page.getByRole('button', { name: 'Appearance' }).click();
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
    }
  });
  const windowTasks = await ctx.longTasks(windowStart);

  await page.getByRole('button', { name: 'Library' }).click();
  const book = page.locator('.library__book', { hasText: 'long-book' });
  await book.waitFor();
  await page.waitForTimeout(500);
  // The first open's mark would end the wait below at once.
  await page.evaluate(() => performance.clearMarks('first-page-rendered'));
  const open = await ctx.measureFrames(async () => {
    await book.click();
    await ctx.markTime('first-page-rendered');
    await page.waitForTimeout(400); // the view's fade (180 ms) and a margin
  });
  return { windows, windowTasks, open };
}

/**
 * T2.8.2 budgets: windows open with no long task, and transitions add no dropped frames compared
 * with Fast mode (window open and book open). Headless runs on a software GPU, so the absolute
 * dropped-frame counts are reported, and the budget is on the difference.
 */
export const motion: Scenario = {
  name: 'motion',
  description: 'Appearance window ×5 and Library → book, Smooth vs Fast transitions',
  async run(ctx) {
    await servePdf(ctx.page, 'long-book');
    const fast = await phases(ctx, 'fast');
    const full = await phases(ctx, 'full');
    return {
      windowLongTaskCount: full.windowTasks.longTaskCount,
      windowExtraDropped: full.windows.droppedFrames - fast.windows.droppedFrames,
      openExtraDropped: full.open.droppedFrames - fast.open.droppedFrames,
      windowDroppedFull: full.windows.droppedFrames,
      windowDroppedFast: fast.windows.droppedFrames,
      openDroppedFull: full.open.droppedFrames,
      openDroppedFast: fast.open.droppedFrames,
      windowFrameP95Ms: full.windows.frameP95Ms,
    };
  },
};
