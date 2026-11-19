import { test, expect } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

test('hovering a reference previews its equation; moving away hides it', async ({ page }) => {
  test.setTimeout(60_000);
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.keyboard.press('g');
  await page.keyboard.type('41');
  await page.keyboard.press('Enter');
  const link = page
    .locator('.page-scroller__page[data-page="40"] a.eq-link[data-label="1.1"]')
    .first();
  await expect(link).toBeAttached({ timeout: 20_000 });
  await link.hover(); // scrolls into view and retries if the layer is rebuilt
  const popup = page.getByRole('tooltip');
  await expect(popup).toBeVisible();
  await expect(popup).toContainText('(1.1) · p. 1');
  // The crop is painted (not a blank canvas).
  await expect
    .poll(() =>
      popup.locator('canvas').evaluate((el) => {
        const c = el as unknown as {
          width: number;
          height: number;
          getContext(t: '2d'): { getImageData(...a: number[]): { data: Uint8ClampedArray } } | null;
        };
        const data = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data;
        if (!data || c.width === 0) return false;
        for (let i = 0; i < data.length; i += 4 * 13) if (data[i] !== data[0]) return true;
        return false;
      }),
    )
    .toBe(true);
  await page.mouse.move(5, 5);
  await expect(popup).toHaveCount(0);
});
