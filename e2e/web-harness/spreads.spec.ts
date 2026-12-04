import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T1.7.2b: two-page spreads, with or without the cover alone; a setting of the book.

const sheet = (page: Page, i: number) => page.locator(`.page-scroller__page[data-page="${i}"]`);
const box = async (page: Page, i: number) => {
  const b = await sheet(page, i).boundingBox();
  if (!b) throw new Error(`page ${i} not laid out`);
  return b;
};

async function choose(page: Page, label: string) {
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('dialog', { name: 'Appearance' }).getByLabel(label, { exact: true }).check();
  await page.keyboard.press('Escape');
}

test('spreads: two pages side by side, cover alone, ink on the right page', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await servePdf(page, 'right-labels');
  const url = `/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`;
  await page.goto(url);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);

  await choose(page, 'Two pages side by side');
  await expect.poll(async () => (await box(page, 1)).y - (await box(page, 0)).y).toBe(0);
  const [a, b] = [await box(page, 0), await box(page, 1)];
  expect(b.x).toBeGreaterThan(a.x + a.width);
  // Centered on the fold: as much room left of page 1 as right of page 2.
  const view = await page.locator('.page-scroller').first().boundingBox();
  if (!view) throw new Error('no view');
  const left = a.x - view.x;
  const right = view.x + view.width - (b.x + b.width);
  expect(Math.abs(left - right)).toBeLessThan(24); // (a scrollbar on one side)
  await expect.poll(() => pagePainted(page, 1)).toBe(true);

  // A stroke on the right-hand page lands on page 2.
  await page.getByRole('button', { name: 'Ink', exact: true }).click();
  await page.getByRole('button', { name: 'Draw with the mouse' }).click();
  await page.mouse.move(b.x + b.width * 0.3, b.y + 200);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++)
    await page.mouse.move(b.x + b.width * 0.3 + i * 10, b.y + 200 + i * 3);
  await page.mouse.up();
  await expect(sheet(page, 1)).toHaveAttribute('data-ink-strokes', '1');
  await expect(sheet(page, 0)).not.toHaveAttribute('data-ink-strokes');
  await page.getByRole('button', { name: 'Draw with the mouse' }).click();

  // Cover alone: page 1 centered by itself, then 2–3 on a row.
  await choose(page, 'Two pages, cover alone');
  await expect.poll(async () => (await box(page, 2)).y - (await box(page, 1)).y).toBe(0);
  const cover = await box(page, 0);
  const now = await page.locator('.page-scroller').first().boundingBox(); // the ink bar narrowed it
  if (!now) throw new Error('no view');
  expect(Math.abs(cover.x + cover.width / 2 - (now.x + now.width / 2))).toBeLessThan(12);

  // A book setting: kept for this book after a reload.
  await page.goto(url);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page
    .locator('.page-scroller')
    .first()
    .evaluate((el) => (el.scrollTop = 0));
  await expect(sheet(page, 2)).toBeAttached();
  await expect.poll(async () => (await box(page, 2)).y - (await box(page, 1)).y).toBe(0);

  // Back to one page.
  await choose(page, 'One page');
  await expect.poll(async () => (await box(page, 1)).y > (await box(page, 0)).y).toBe(true);
});
