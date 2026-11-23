import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

async function openLongBook(page: Page) {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
}

const pane = (page: Page, n: number) => page.getByLabel(`Pages, pane ${n}`, { exact: true });

test('split view: panes scroll independently; navigation acts on the focused pane', async ({
  page,
}) => {
  await openLongBook(page);
  await page.getByRole('button', { name: 'Two panes side by side' }).click();
  await expect(pane(page, 1)).toBeVisible();
  await expect(pane(page, 2)).toBeVisible();
  // Pane 2 opens where the reader was; navigation goes to the focused pane.
  await pane(page, 2).click();
  await page.keyboard.press('g');
  await page.keyboard.type('41');
  await page.keyboard.press('Enter');
  await expect.poll(() => pagePainted(page, 40)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('41');
  // Pane 1 stayed on page 1: focusing it shows its own page.
  await pane(page, 1).click();
  await expect(page.getByLabel('Page number')).toHaveValue('1');
  await expect(pane(page, 1)).toHaveClass(/page-scroller--focused/);
  await expect(pane(page, 2)).not.toHaveClass(/page-scroller--focused/);
});

test('split view: dividers resize panes; layouts switch without losing the focused place', async ({
  page,
}) => {
  await openLongBook(page);
  await page.getByRole('button', { name: 'Two panes side by side' }).click();
  const before = (await pane(page, 1).boundingBox())?.width ?? 0;
  const divider = page.getByRole('separator', { name: 'Resize panes left and right' });
  const box = await divider.boundingBox();
  if (!box) throw new Error('no divider');
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x - 200, box.y + 200, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => (await pane(page, 1).boundingBox())?.width ?? 0)
    .toBeLessThan(before - 150);
  // Keyboard: arrows move a focused divider.
  const narrow = (await pane(page, 1).boundingBox())?.width ?? 0;
  await divider.focus();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => (await pane(page, 1).boundingBox())?.width ?? 0)
    .toBeGreaterThan(narrow);

  await page.getByRole('button', { name: 'Four panes' }).click();
  for (const n of [1, 2, 3, 4]) await expect(pane(page, n)).toBeVisible();
  await pane(page, 4).click();
  await page.keyboard.press('g');
  await page.keyboard.type('300');
  await page.keyboard.press('Enter');
  await expect.poll(() => pagePainted(page, 299)).toBe(true);
  // Back to one pane: the last pane is closed, focus moves to a surviving pane.
  await page.getByRole('button', { name: 'One pane' }).click();
  await expect(page.getByLabel('Pages', { exact: true })).toBeVisible();
  await expect(page.locator('.page-scroller')).toHaveCount(1);
  await expect(page.getByLabel('Page number')).toHaveValue('1');
});
