import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

const BOOK = `/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`;

/** Types `n` into the page box; `lands` is the page expected on screen (input is clamped). */
async function goToPage(page: Page, n: number, lands = n) {
  await page.keyboard.press('g');
  await expect(page.getByLabel('Page number')).toBeFocused();
  await page.keyboard.type(String(n));
  await page.keyboard.press('Enter');
  await expect.poll(() => pagePainted(page, lands - 1)).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await servePdf(page, 'long-book');
  await page.goto(BOOK);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
});

test('go to p. 300, reload, and land on p. 300', async ({ page }) => {
  await goToPage(page, 300);
  await expect(page.getByLabel('Page number')).toHaveValue('300');
  await page.waitForTimeout(1500); // the debounced save
  await page.reload();
  await expect.poll(() => pagePainted(page, 299)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('300');
});

test('the place survives an immediate reload (saved on pagehide)', async ({ page }) => {
  await goToPage(page, 500);
  await page.reload();
  await expect.poll(() => pagePainted(page, 499)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('500');
});

test('Esc in the page box keeps the current page; out-of-range input clamps', async ({ page }) => {
  await page.keyboard.press('g');
  await page.keyboard.type('77');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Page number')).toHaveValue('1');
  await goToPage(page, 5000, 1000);
  await expect(page.getByLabel('Page number')).toHaveValue('1000');
});

test('keyboard scrolling works on the focused page list', async ({ page }) => {
  const top = () =>
    page
      .locator('.page-scroller')
      .evaluate((el) => (el as unknown as { scrollTop: number }).scrollTop);
  const before = await top();
  await page.keyboard.press('PageDown');
  await expect.poll(top).toBeGreaterThan(before);
  await page.keyboard.press('End');
  await expect.poll(() => pagePainted(page, 999)).toBe(true);
});
