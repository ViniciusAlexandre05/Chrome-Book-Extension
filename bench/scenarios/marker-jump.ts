import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import type { Scenario } from '../lib/context.ts';

/**
 * §10.2 "Jump to marker / Return: ≤ 100 ms usable, ≤ 300 ms sharp" (T1.4.3): a marker on p. 600
 * of the 1,000-page book, the reader far away on p. 5 for a moment (marker pages stay
 * pre-rendered at low res meanwhile), then a click on its chip. From the click
 * (`marker-jump-start`) to the page drawn at all (`marker-usable`) and at full resolution
 * (`marker-sharp`).
 */
export const markerJump: Scenario = {
  name: 'marker-jump',
  description: 'Click a marker chip for p. 600 while reading p. 5 of the 1,000-page book',
  async run(ctx) {
    const { page } = ctx;
    await servePdf(page, 'long-book');
    await page.goto(`${ctx.baseUrl}?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
    await ctx.markTime('first-page-rendered');
    await ctx.markTime('book-settled', 30_000);
    const goTo = async (n: number) => {
      await page.keyboard.press('g');
      await page.keyboard.type(String(n));
      await page.keyboard.press('Enter');
    };
    await goTo(600);
    await page.waitForTimeout(800);
    await page.getByLabel('Pages', { exact: true }).focus();
    await page.keyboard.press('Alt+m');
    const chip = page.getByRole('navigation', { name: 'Markers' }).getByRole('button', {
      name: 'p. 600',
    });
    await chip.waitFor();
    await goTo(5);
    await page.waitForTimeout(1500); // reading p. 5; the marker page is pre-rendered meanwhile
    await chip.click();
    const start = await ctx.markTime('marker-jump-start');
    const usable = await ctx.markTime('marker-usable');
    const sharp = await ctx.markTime('marker-sharp', 10_000);
    return { usableMs: usable - start, sharpMs: sharp - start, ...(await ctx.longTasks()) };
  },
};
