import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

async function openIndexedLongBook(page: Page) {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.getByText('2000 equations', { exact: true })).toBeVisible({ timeout: 90_000 });
}

const pane = (page: Page, n: number) => page.getByLabel(`Pages, pane ${n}`, { exact: true });

/** Everything the workspace should bring back, as numbers to compare. */
async function snapshot(page: Page) {
  const scroll = async (n: number) => pane(page, n).evaluate((el) => Math.round(el.scrollTop));
  const box = async (name: string) => {
    const b = await page.getByRole('dialog', { name }).boundingBox();
    return b && [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)];
  };
  return {
    pane1: await scroll(1),
    pane2: await scroll(2),
    pane1Width: Math.round((await pane(page, 1).boundingBox())?.width ?? 0),
    focused2: /page-scroller--focused/.test((await pane(page, 2).getAttribute('class')) ?? ''),
    page: await page.getByLabel('Page number').inputValue(),
    w1: await box('Equation (1.1)'),
    w2: await box('Equation (4.43)'),
  };
}

test('set up 2 panes and 2 windows, reload: everything is identical', async ({ page }) => {
  test.setTimeout(180_000);
  await openIndexedLongBook(page);
  await page.getByRole('button', { name: 'Two panes side by side' }).click();
  // Move the divider.
  const divider = page.getByRole('separator', { name: 'Resize panes left and right' });
  await divider.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  // Pane 1 on p. 74 (scrolled a little), pane 2 on p. 300, focused.
  await pane(page, 1).click();
  await page.keyboard.press('g');
  await page.keyboard.type('74');
  await page.keyboard.press('Enter');
  await pane(page, 1).focus();
  await page.keyboard.press('ArrowDown');
  await pane(page, 2).click();
  await page.keyboard.press('g');
  await page.keyboard.type('300');
  await page.keyboard.press('Enter');
  // Two windows.
  for (const label of ['1.1', '4.43']) {
    await pane(page, 2).focus();
    await page.keyboard.press('Control+e');
    await page.keyboard.type(label);
    await expect(
      page.getByRole('dialog', { name: 'Go to equation' }).getByRole('option').first(),
    ).toContainText(`(${label})`);
    await page.keyboard.press('Shift+Enter');
  }
  await page.waitForTimeout(800); // positions settle (debounced)
  const before = await snapshot(page);
  expect(before.focused2).toBe(true);
  expect(before.page).toBe('300');

  await page.reload();
  await expect(pane(page, 2)).toBeVisible();
  await expect.poll(() => pagePainted(page, 299)).toBe(true);
  await expect.poll(() => snapshot(page)).toEqual(before);
});

test('the workspace also survives a reload right after a change', async ({ page }) => {
  test.setTimeout(120_000);
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Four panes' }).click();
  await page.reload(); // no pause
  for (const n of [1, 2, 3, 4]) await expect(pane(page, n)).toBeVisible();
  await page.getByRole('button', { name: 'One pane' }).click();
  await page.reload();
  await expect(page.locator('.page-scroller')).toHaveCount(1);
});
