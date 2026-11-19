import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

const BOOK = `/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`;

/** Height / width of page 1 as shown: 720/504 ≈ 1.43 uncropped; the text block is taller. */
const shownAspect = (page: Page) =>
  page.locator('.page-scroller__page[data-page="0"]').evaluate((el) => {
    const r = (
      el as unknown as { getBoundingClientRect(): { width: number; height: number } }
    ).getBoundingClientRect();
    return r.height / r.width;
  });

test('trim margins crops the empty margins, remembers it, and can be turned off', async ({
  page,
}) => {
  await servePdf(page, 'long-book');
  await page.goto(BOOK);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const full = await shownAspect(page);
  expect(full).toBeCloseTo(720 / 504, 1);

  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByLabel('Trim margins (this book)').check();
  // 1 in margins on a 7 × 10 in page: the content is ~5 × 8 in, so the aspect grows to ~1.55.
  await expect.poll(() => shownAspect(page), { timeout: 15_000 }).toBeGreaterThan(full + 0.05);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const cropped = await shownAspect(page);

  // Reopen: the measured boxes are saved with the book, so the crop is there at once.
  await page.waitForTimeout(800);
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  expect(Math.abs((await shownAspect(page)) - cropped)).toBeLessThan(0.03);

  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByLabel('Trim margins (this book)').uncheck();
  await expect.poll(() => shownAspect(page)).toBeCloseTo(full, 2);
});
