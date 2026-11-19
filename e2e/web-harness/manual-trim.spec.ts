import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

const shownAspect = (page: Page) =>
  page.locator('.page-scroller__page[data-page="0"]').evaluate((el) => {
    const r = (
      el as unknown as { getBoundingClientRect(): { width: number; height: number } }
    ).getBoundingClientRect();
    return r.height / r.width;
  });

test('manual trim: drag an edge, Done applies it to every page and is remembered', async ({
  page,
}) => {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const full = await shownAspect(page);

  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'Adjust trim…' }).click();
  const editor = page.getByRole('dialog', { name: 'Adjust trim' });
  await expect(editor).toBeVisible();

  // Drag the left and right edges 15% inwards: the page shows narrower, so taller relative to width.
  for (const [name, dx] of [
    ['Move left edge', 1],
    ['Move right edge', -1],
  ] as const) {
    const h = editor.getByRole('button', { name });
    const box = await h.boundingBox();
    if (!box) throw new Error('no handle');
    const cropBox = await page.locator('.trim-editor__box').boundingBox();
    if (!cropBox) throw new Error('no crop box');
    const pageWidth = cropBox.width;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx * pageWidth * 0.15, box.y + box.height / 2, {
      steps: 5,
    });
    await page.mouse.up();
  }
  // Keyboard nudge works too (accessibility).
  await editor.getByRole('button', { name: 'Move top edge' }).focus();
  await page.keyboard.press('ArrowDown');
  await editor.getByRole('button', { name: 'Done' }).click();
  await expect(editor).toHaveCount(0);
  await expect.poll(() => shownAspect(page)).toBeGreaterThan(full + 0.2);
  const cropped = await shownAspect(page);
  await page.waitForTimeout(700);
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  expect(Math.abs((await shownAspect(page)) - cropped)).toBeLessThan(0.02);
});

test('manual trim: Esc cancels without changing anything', async ({ page }) => {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const full = await shownAspect(page);
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'Adjust trim…' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Adjust trim' })).toHaveCount(0);
  expect(await shownAspect(page)).toBeCloseTo(full, 2);
});
