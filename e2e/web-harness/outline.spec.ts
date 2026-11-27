import { test, expect } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

test.beforeEach(async ({ page }) => {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
});

test('the outline sidebar jumps to chapters and sections', async ({ page }) => {
  await page.getByRole('button', { name: 'Contents' }).click();
  const toc = page.getByRole('tree', { name: 'Table of contents' });
  await expect(toc).toBeVisible();
  // Titles that already carry their number ('Chapter 3') get no second one (T2.2.8).
  await expect(toc.locator('.outline__number')).toHaveCount(0);
  // Chapter 3 starts on page 81 (index 80).
  await toc.getByRole('button', { name: 'Chapter 3', exact: true }).click();
  await expect.poll(() => pagePainted(page, 80)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('81');
  // Sections are collapsed until the chapter is expanded; Section 3.2 is on page 106.
  await expect(toc.getByRole('button', { name: 'Section 3.2' })).toHaveCount(0);
  await toc.getByRole('button', { name: 'Expand Chapter 3' }).click();
  await toc.getByRole('button', { name: 'Section 3.2' }).click();
  await expect.poll(() => pagePainted(page, 105)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('106');
});

test('Contents toggles, and a book without an outline says so', async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Contents' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(page.getByRole('tree')).toHaveCount(0);

  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await page.getByRole('button', { name: 'Contents' }).click();
  await expect(page.getByText('This book has no table of contents.')).toBeVisible();
});
