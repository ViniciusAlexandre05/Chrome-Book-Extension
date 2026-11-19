import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

async function openIndexedLongBook(page: Page) {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  // Wait for the whole book to be indexed ("…" goes away).
  await expect(page.getByText('2000 equations', { exact: true })).toBeVisible({ timeout: 90_000 });
}

test('Ctrl+E, type 4.43, Enter: the view is on the right page', async ({ page }) => {
  test.setTimeout(120_000);
  await openIndexedLongBook(page);
  await page.keyboard.press('Control+e');
  const dialog = page.getByRole('dialog', { name: 'Go to equation' });
  await expect(dialog).toBeVisible();
  await page.keyboard.type('4.43');
  await expect(dialog.getByRole('option').first()).toContainText('(4.43)');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  // (4.43) is defined on p. 142.
  await expect.poll(() => pagePainted(page, 141)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('142');
});

test('a reference click pins its equation; Go to jumps; Esc closes', async ({ page }) => {
  test.setTimeout(120_000);
  await openIndexedLongBook(page);
  await page.keyboard.press('Control+e');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Go to equation' })).toHaveCount(0);
  // Chapter 2 pages refer back to Eq. (1.1) on p. 1.
  await page.keyboard.press('g');
  await page.keyboard.type('41');
  await page.keyboard.press('Enter');
  await expect.poll(() => pagePainted(page, 40)).toBe(true);
  const link = page
    .locator('.page-scroller__page[data-page="40"] a.eq-link[data-label="1.1"]')
    .first();
  await expect(link).toBeAttached();
  await link.click();
  const win = page.getByRole('dialog', { name: 'Equation (1.1)' });
  await expect(win).toBeVisible();
  await expect(win).toContainText('p. 1');
  // Pinning doesn't move the reader.
  await expect(page.getByLabel('Page number')).toHaveValue('41');
  await win.getByRole('button', { name: 'Go to' }).click();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('1');
  await page.keyboard.press('Escape');
  await expect(win).toHaveCount(0);
});

test('pin 3 windows, drag one, reload: all 3 restored where they were', async ({ page }) => {
  test.setTimeout(150_000);
  await openIndexedLongBook(page);
  for (const label of ['1.1', '4.43', '12.7']) {
    await page.keyboard.press('Control+e');
    await page.keyboard.type(label);
    await expect(
      page.getByRole('dialog', { name: 'Go to equation' }).getByRole('option').first(),
    ).toContainText(`(${label})`);
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByRole('dialog', { name: `Equation (${label})` })).toBeVisible();
  }
  const moved = page.getByRole('dialog', { name: 'Equation (4.43)' });
  const bar = moved.locator('.eq-window__bar');
  const box = await bar.boundingBox();
  if (!box) throw new Error('no title bar');
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 180, box.y + 200, { steps: 5 });
  await page.mouse.up();
  const before = await moved.boundingBox();
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  for (const label of ['1.1', '4.43', '12.7']) {
    await expect(page.getByRole('dialog', { name: `Equation (${label})` })).toBeVisible();
  }
  const after = await page.getByRole('dialog', { name: 'Equation (4.43)' }).boundingBox();
  expect(after?.x).toBeCloseTo(before?.x ?? NaN, 0);
  expect(after?.y).toBeCloseTo(before?.y ?? NaN, 0);
  // The crop comes back too once the index is loaded.
  await expect(
    page.getByRole('dialog', { name: 'Equation (12.7)' }).locator('canvas.eq-crop'),
  ).toBeVisible({ timeout: 30_000 });
});

test('the Equations tab lists, searches and jumps', async ({ page }) => {
  test.setTimeout(120_000);
  await openIndexedLongBook(page);
  await page.getByRole('button', { name: 'Contents' }).click();
  await page.getByRole('tab', { name: 'Equations' }).click();
  await page.getByLabel('Find equation').fill('12.7');
  const list = page.getByRole('list', { name: 'Equations' });
  await list
    .getByRole('button', { name: /\(12\.7\)/ })
    .first()
    .click();
  await expect.poll(() => pagePainted(page, 443)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('444');
});
