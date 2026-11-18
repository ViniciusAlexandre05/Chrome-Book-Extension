import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

type Scrollable = { scrollTop: number; scrollHeight: number; clientHeight: number };
const SCROLLER = '.page-scroller';

async function scrollTo(page: Page, top: number) {
  await page.evaluate(
    ([sel, y]) => {
      const doc = (
        globalThis as unknown as { document: { querySelector(s: string): Scrollable | null } }
      ).document;
      const el = doc.querySelector(sel as string);
      if (el) el.scrollTop = y as number;
    },
    [SCROLLER, top] as const,
  );
}

test('the 1,000-page book scrolls end to end with fewer than 10 page nodes alive', async ({
  page,
}) => {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const scrollHeight = await page
    .locator(SCROLLER)
    .evaluate((el) => (el as unknown as Scrollable).scrollHeight);
  let maxNodes = 0;
  for (let step = 1; step <= 40; step++) {
    await scrollTo(page, (scrollHeight * step) / 40);
    await page.waitForTimeout(16);
    maxNodes = Math.max(maxNodes, await page.locator('.page-scroller__page').count());
  }
  expect(maxNodes).toBeGreaterThan(0);
  expect(maxNodes).toBeLessThan(10);
  // The end of the book renders, then jumping back to the start renders page 1 again.
  await expect.poll(() => pagePainted(page, 999), { timeout: 10_000 }).toBe(true);
  await scrollTo(page, 0);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
});
