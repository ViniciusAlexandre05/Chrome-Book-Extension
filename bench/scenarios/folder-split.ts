import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import type { Scenario } from '../lib/context.ts';

/**
 * §9.3–9.4, T2.5.3: a folder's book + notebook split. The 1,000-page book scrolls in its pane
 * (3 s at 800 px/s, then 3 s at 4,000 px/s) while the notebook pane beside it scrolls too, with
 * ink on its first page. Frames and long tasks are budgeted during the scrolling; heap at the end.
 */
export const scrollFolderSplit: Scenario = {
  name: 'scroll-folder-split',
  description: 'Book + notebook split: both panes scrolling, 800 then 4,000 px/s',
  async run(ctx) {
    const page = ctx.page;
    await servePdf(page, 'long-book');
    await page.goto(`${ctx.baseUrl}?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
    await ctx.markTime('first-page-rendered');
    await ctx.markTime('book-settled', 30_000);
    await page.getByRole('button', { name: 'Library' }).click();
    await page.getByRole('button', { name: '+ New folder' }).click();
    const form = page.getByRole('dialog', { name: 'New folder' });
    await form.getByLabel('Name').fill('Bench');
    await form.getByRole('button', { name: 'Create' }).click();
    await page.getByRole('button', { name: 'Add books from library' }).click();
    const add = page.getByRole('dialog', { name: 'Add books from library' });
    await add.getByLabel('long-book').check();
    await add.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('tab', { name: 'Notebooks' }).click();
    await page.getByRole('button', { name: 'New notebook' }).click();
    await page
      .getByRole('dialog', { name: 'New notebook' })
      .getByRole('button', { name: 'Create' })
      .click();
    // Ten pages to scroll through, and ink on the first.
    const nb = page.getByRole('dialog', { name: 'Notebook' });
    for (let i = 0; i < 9; i++) await nb.getByRole('button', { name: 'Add page' }).click();
    await nb.getByText('p. 10 of 10').waitFor();
    await page.locator('.nb-scroller').evaluate((el) => (el.scrollTop = 0));
    const sheet = await page.locator('.nb-page[data-page="0"]').boundingBox();
    if (!sheet) throw new Error('no notebook page');
    await page.mouse.move(sheet.x + 50, sheet.y + 100);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++)
      await page.mouse.move(sheet.x + 50 + i * 10, sheet.y + 100 + i * 4);
    await page.mouse.up();
    await nb.getByRole('button', { name: 'Close notebook' }).click();

    await page.getByRole('button', { name: 'Split' }).click();
    await ctx.markTime('first-page-rendered', 30_000);
    await page.locator('.folder-split .nb-page').first().waitFor();
    await page.waitForTimeout(1500);

    const scrollStart = await page.evaluate(() => performance.now());
    const frames = await ctx.measureFrames(async () => {
      await page.evaluate(async () => {
        type El = { scrollTop: number };
        const doc = (globalThis as unknown as { document: { querySelector(s: string): El | null } })
          .document;
        const raf = (
          globalThis as unknown as { requestAnimationFrame(cb: (t: number) => void): number }
        ).requestAnimationFrame;
        const book = doc.querySelector('.folder-split .page-scroller');
        const notes = doc.querySelector('.folder-split .nb-scroller');
        if (!book || !notes) throw new Error('no panes');
        const run = (pxPerSec: number, ms: number) =>
          new Promise<void>((resolve) => {
            const start = performance.now();
            let last = start;
            const step = (t: number) => {
              const d = (pxPerSec * (t - last)) / 1000;
              book.scrollTop += d;
              notes.scrollTop += d / 4; // the notebook is short: slower, so it doesn't hit the end
              last = t;
              if (t - start < ms) raf(step);
              else resolve();
            };
            raf(step);
          });
        await run(800, 3000);
        await run(4000, 3000);
      });
    });
    await page.waitForTimeout(1500);
    return {
      ...frames,
      ...(await ctx.longTasks(scrollStart)),
      heapUsedMB: await ctx.heapUsedMB(),
    };
  },
};
