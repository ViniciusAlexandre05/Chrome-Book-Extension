import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, firstPageLuma, pagePainted, servePdf } from '../serve-pdf.ts';

const open = async (page: Page, name: string) => {
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/${name}.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
};

test.beforeEach(async ({ page }) => {
  await servePdf(page, 'right-labels');
  await servePdf(page, 'references');
});

test('choosing Night recolors the pages and is remembered', async ({ page }) => {
  await open(page, 'right-labels');
  expect(await firstPageLuma(page)).toBeGreaterThan(200);
  const button = page.getByRole('button', { name: 'Appearance' });
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Appearance' });
  await dialog.getByRole('radio', { name: 'Night' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
  await expect.poll(() => firstPageLuma(page)).toBeLessThan(60);
  // Esc closes the panel and returns focus to its button.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
  // Survives an immediate reload (journaled, then saved).
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
  expect(await firstPageLuma(page)).toBeLessThan(60);
});

test('original colors apply to this book only, and persist', async ({ page }) => {
  await open(page, 'right-labels');
  await page.getByRole('button', { name: 'Appearance' }).click();
  const dialog = page.getByRole('dialog', { name: 'Appearance' });
  await dialog.getByRole('radio', { name: 'Night' }).check();
  await dialog.getByLabel('Original colors for this book').check();
  await expect.poll(() => firstPageLuma(page)).toBeGreaterThan(200); // white page again
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  expect(await firstPageLuma(page)).toBeGreaterThan(200);
  // Another book is still recolored by Night.
  await open(page, 'references');
  expect(await firstPageLuma(page)).toBeLessThan(60);
});

test('warm filter and extra dim show their overlays at the chosen strength', async ({ page }) => {
  await open(page, 'right-labels');
  const warm = page.locator('.comfort-overlay--warm');
  const dim = page.locator('.comfort-overlay--dim');
  await expect(warm).toBeHidden();
  await expect(dim).toBeHidden();
  await page.getByRole('button', { name: 'Appearance' }).click();
  const dialog = page.getByRole('dialog', { name: 'Appearance' });
  await dialog.getByLabel('Warm filter').fill('30');
  await dialog.getByLabel('Extra dim').fill('40');
  await expect(warm).toBeVisible();
  await expect(warm).toHaveCSS('opacity', '0.3');
  await expect(warm).toHaveCSS('mix-blend-mode', 'multiply');
  await expect(dim).toHaveCSS('opacity', '0.4');
  // Overlays never block the pages.
  await expect(warm).toHaveCSS('pointer-events', 'none');
  await dialog.getByLabel('Warm filter').fill('0');
  await expect(warm).toBeHidden();
});
