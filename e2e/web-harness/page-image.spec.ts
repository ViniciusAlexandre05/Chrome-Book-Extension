import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

async function openLongBook(page: Page) {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
}

/** Ink on page 1's canvas: Σ(255 − luma), and the number of mid-grey (edge) pixels. */
function stats(page: Page) {
  return page.evaluate(() => {
    const doc = (globalThis as unknown as { document: { querySelector(s: string): unknown } })
      .document;
    const c = doc.querySelector('.page-scroller__sheet > canvas[data-page="0"]') as {
      width: number;
      height: number;
      getContext(t: '2d'): {
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      };
    };
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    let grey = 0;
    for (let i = 0; i < d.length; i += 4) {
      const y = (d[i] ?? 0) * 0.2126 + (d[i + 1] ?? 0) * 0.7152 + (d[i + 2] ?? 0) * 0.0722;
      ink += 255 - y;
      if (y > 70 && y < 190) grey++;
    }
    return { ink, grey };
  });
}

const filterPrimitives = (page: Page) =>
  page.evaluate(() => {
    const doc = (
      globalThis as unknown as {
        document: {
          getElementById(id: string): { children: ArrayLike<{ tagName: string }> } | null;
        };
      }
    ).document;
    const f = doc.getElementById('reader-page-colors');
    return f ? Array.from(f.children).map((c) => c.tagName) : [];
  });

async function slider(page: Page, name: string, value: number) {
  await page.getByRole('slider', { name }).fill(String(value));
}

test('page image: darken text and sharpen change the drawn page, per book, saved', async ({
  page,
}) => {
  await openLongBook(page);
  await page.waitForTimeout(400);
  const before = await stats(page);
  expect(await filterPrimitives(page)).toEqual(['feColorMatrix']); // the theme only

  await page.getByRole('button', { name: 'Appearance' }).click();
  await slider(page, 'Darken text', 200);
  await expect.poll(() => filterPrimitives(page)).toEqual(['feComponentTransfer', 'feColorMatrix']);
  // Darker text: more ink on the drawn page (the paper stays the theme's page color).
  await expect.poll(async () => (await stats(page)).ink).toBeGreaterThan(before.ink * 1.05);
  const darkened = await stats(page);
  await slider(page, 'Sharpen (scans)', 100);
  await expect
    .poll(() => filterPrimitives(page))
    .toEqual(['feConvolveMatrix', 'feComponentTransfer', 'feColorMatrix']);
  // Sharper edges: fewer in-between grey pixels.
  await expect.poll(async () => (await stats(page)).grey).toBeLessThan(darkened.grey * 0.95);

  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect
    .poll(() => filterPrimitives(page))
    .toEqual(['feConvolveMatrix', 'feComponentTransfer', 'feColorMatrix']);

  // Reset returns to the theme-only chain.
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'Reset page image' }).click();
  await expect.poll(() => filterPrimitives(page)).toEqual(['feColorMatrix']);
  await expect.poll(async () => (await stats(page)).ink).toBeCloseTo(before.ink, -3);
});

test('page image applies with original colors too (no theme matrix)', async ({ page }) => {
  await openLongBook(page);
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByLabel('Original colors for this book').check();
  await slider(page, 'Contrast', 150);
  await expect.poll(() => filterPrimitives(page)).toEqual(['feColorMatrix']);
});
