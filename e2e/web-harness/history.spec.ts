import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

async function openLongBook(page: Page) {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
}

async function goToPage(page: Page, n: number) {
  await page.keyboard.press('g');
  await page.keyboard.type(String(n));
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Page number')).toHaveValue(String(n));
}

const pageNumber = (page: Page) => page.getByLabel('Page number');

test('↩ Return flips between the place before a jump and the jump target', async ({ page }) => {
  await openLongBook(page);
  const ret = page.getByRole('button', { name: 'Return', exact: true });
  await expect(ret).toBeDisabled(); // no jump yet
  // Scrolling is not a jump.
  await page.getByLabel('Pages', { exact: true }).focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('PageDown');
  await expect(pageNumber(page)).not.toHaveValue('1');
  const read = await pageNumber(page).inputValue();
  await expect(ret).toBeDisabled();

  await goToPage(page, 300);
  await expect(ret).toBeEnabled();
  await page.keyboard.press('Alt+Backspace');
  await expect(pageNumber(page)).toHaveValue(read);
  await page.keyboard.press('Alt+Backspace');
  await expect(pageNumber(page)).toHaveValue('300');
  await ret.click();
  await expect(pageNumber(page)).toHaveValue(read);
  await expect.poll(() => pagePainted(page, Number(read) - 1)).toBe(true);
});

test('Alt+← / Alt+→ walk the jump history', async ({ page }) => {
  await openLongBook(page);
  await page.getByLabel('Pages', { exact: true }).focus();
  await goToPage(page, 100);
  await goToPage(page, 200);
  await goToPage(page, 300);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(pageNumber(page)).toHaveValue('200');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(pageNumber(page)).toHaveValue('100');
  await page.keyboard.press('Alt+ArrowRight');
  await expect(pageNumber(page)).toHaveValue('200');
  // The tab's own history isn't touched (Alt+← would otherwise leave the reader).
  await expect(page.getByRole('main')).toBeVisible();
});

test('each pane has its own history', async ({ page }) => {
  await openLongBook(page);
  await page.getByRole('button', { name: 'Two panes side by side' }).click();
  await page.getByLabel('Pages, pane 2', { exact: true }).click();
  await goToPage(page, 500);
  await page.getByLabel('Pages, pane 1', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Return', exact: true })).toBeDisabled();
  await page.getByLabel('Pages, pane 2', { exact: true }).click();
  await page.keyboard.press('Alt+Backspace');
  await expect(pageNumber(page)).toHaveValue('1');
});
