import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import type { Scenario } from '../lib/context.ts';

/**
 * §10.2 "Equation popup on hover or tap ≤ 100 ms": from the end of the hover delay
 * (`eq-hover-delay-end`) to the equation's crop on screen (`eq-popup-visible`). The reader
 * spends a moment on the page first, as when reading, so crop prefetch has its chance.
 */
export const eqPopup: Scenario = {
  name: 'eq-popup',
  description: 'Hover an equation reference on p. 41 of the 1,000-page book',
  async run(ctx) {
    const { page } = ctx;
    await servePdf(page, 'long-book');
    await page.goto(`${ctx.baseUrl}?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
    await ctx.markTime('first-page-rendered');
    await page.keyboard.press('g');
    await page.keyboard.type('41');
    await page.keyboard.press('Enter');
    const link = page
      .locator('.page-scroller__page[data-page="40"] a.eq-link[data-label="1.1"]')
      .first();
    await link.waitFor({ state: 'attached', timeout: 20_000 });
    await page.waitForTimeout(500);
    await link.hover();
    const visible = await ctx.markTime('eq-popup-visible');
    const delayEnd = await ctx.markTime('eq-hover-delay-end');
    return { popupVisibleMs: visible - delayEnd, ...(await ctx.longTasks()) };
  },
};
