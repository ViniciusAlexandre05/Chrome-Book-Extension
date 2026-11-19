import { test, expect } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

test('the equation index fills in, is saved, and loads at once on reopen', async ({ page }) => {
  await servePdf(page, 'right-labels');
  const url = `/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`;
  await page.goto(url);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  // right-labels has 24 equations; "…" disappears when the index is complete.
  await expect(page.getByText('24 equations', { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByText('24 equations', { exact: true })).toBeVisible({ timeout: 3_000 });
});
