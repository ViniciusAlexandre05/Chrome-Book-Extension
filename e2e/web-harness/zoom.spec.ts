import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

const BOOK = `/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`;

type Box = { top: number; left: number; width: number; height: number };
const slotBox = (page: Page, i: number) =>
  page.locator(`.page-scroller__page[data-page="${i}"]`).evaluate((el) => {
    const r = (el as unknown as { getBoundingClientRect(): Box }).getBoundingClientRect();
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  });

test.beforeEach(async ({ page }) => {
  await servePdf(page, 'long-book');
  await page.goto(BOOK);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
});

test('Ctrl+= zooms in from fit width, Ctrl+0 goes back', async ({ page }) => {
  const zoom = page.getByLabel('Zoom level');
  await expect(zoom).toHaveValue('fit-width');
  const before = await slotBox(page, 0);
  await page.keyboard.press('Control+Equal');
  await expect(zoom).not.toHaveValue('fit-width');
  await expect.poll(async () => (await slotBox(page, 0)).width).toBeGreaterThan(before.width);
  await page.keyboard.press('Control+Digit0');
  await expect(zoom).toHaveValue('fit-width');
  await expect
    .poll(async () => Math.round((await slotBox(page, 0)).width))
    .toBe(Math.round(before.width));
});

test('Ctrl+wheel zooms around the pointer', async ({ page }) => {
  const box0 = await slotBox(page, 0);
  // A point on page 1 that is inside the 720 px tall window.
  const mouse = { x: box0.left + box0.width * 0.3, y: box0.top + 300 };
  const fx = (mouse.x - box0.left) / box0.width;
  const fy = (mouse.y - box0.top) / box0.height;
  await page.mouse.move(mouse.x, mouse.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await slotBox(page, 0)).width).toBeGreaterThan(box0.width * 1.2);
  const after = await slotBox(page, 0);
  // The same spot of page 1 is still under the pointer (within a couple of px).
  expect(Math.abs(after.left + after.width * fx - mouse.x)).toBeLessThan(3);
  expect(Math.abs(after.top + after.height * fy - mouse.y)).toBeLessThan(3);
});

test('the zoom select applies presets', async ({ page }) => {
  const before = await slotBox(page, 0);
  await page.getByLabel('Zoom level').selectOption('50');
  await expect.poll(async () => (await slotBox(page, 0)).width).toBeLessThan(before.width);
  await page.getByLabel('Zoom level').selectOption('fit-page');
  await expect(page.getByLabel('Zoom level')).toHaveValue('fit-page');
});

test.describe('on a 2× display', () => {
  test.use({ deviceScaleFactor: 2 });

  test('high zoom renders the visible part sharp (detail overlay)', async ({ page }) => {
    await page.getByLabel('Zoom level').selectOption('400');
    await expect(page.locator('.page-scroller__detail').first()).toBeAttached({ timeout: 10_000 });
    // The overlay is within the 16 MP cap even though the whole page would not be.
    const px = await page
      .locator('.page-scroller__detail')
      .first()
      .evaluate((el) => {
        const c = el as unknown as { width: number; height: number };
        return c.width * c.height;
      });
    expect(px).toBeGreaterThan(0);
    expect(px).toBeLessThan(16_000_000);
  });
});
