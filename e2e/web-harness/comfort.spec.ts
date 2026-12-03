import { test, expect } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T1.7.3: interface size, compact controls, reduce motion, focus mode, the 20-20-20 reminder.

const url = `/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`;

test('comfort: size, density, reduce motion, focus mode', async ({ page }) => {
  await servePdf(page, 'right-labels');
  await page.goto(url);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Appearance' }).click();
  const menu = page.getByRole('dialog', { name: 'Appearance' });

  await menu.getByLabel('Interface size').fill('120');
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          globalThis as unknown as {
            document: { documentElement: { style: { getPropertyValue(n: string): string } } };
          }
        ).document.documentElement.style.getPropertyValue('--ui-scale'),
      ),
    )
    .toBe('1.2');
  await menu.getByLabel('Compact controls').check();
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  await menu.getByLabel('Reduce motion').selectOption('on');
  await expect(page.locator('html')).toHaveAttribute('data-reduce-motion', 'on');

  await menu.getByLabel('Focus mode: hide the toolbars while reading').check();
  await menu.getByLabel('Hide after').selectOption('1000');
  await page.keyboard.press('Escape');
  const view = page.locator('main.book-view');
  await expect(view).toHaveAttribute('data-focus-mode', '');
  // Idle: the bars go (pointer off them, focus on the pages).
  await page.mouse.move(400, 500);
  await page.locator('.page-scroller').first().focus();
  await expect(view).toHaveAttribute('data-chrome-hidden', '', { timeout: 4000 });
  // Scrolling is reading: still hidden.
  await page.mouse.wheel(0, 300);
  await expect(view).toHaveAttribute('data-chrome-hidden', '');
  // A mouse move brings them back.
  await page.mouse.move(420, 520);
  await expect(view).not.toHaveAttribute('data-chrome-hidden');

  // Kept after a reload.
  await page.goto(url);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  await expect(page.locator('main.book-view')).toHaveAttribute('data-focus-mode', '');
});

test('comfort: the 20-20-20 reminder after 20 minutes of reading', async ({ page }) => {
  await page.clock.install();
  await servePdf(page, 'right-labels');
  await page.goto(url);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page
    .getByRole('dialog', { name: 'Appearance' })
    .getByLabel('20-20-20 reminder: a break for your eyes every 20 minutes')
    .check();
  await page.keyboard.press('Escape');
  await page.clock.runFor('19:00');
  await expect(page.getByText(/Time for a short break/)).toHaveCount(0);
  await page.clock.runFor('01:30');
  await expect(page.getByText(/Time for a short break/)).toBeVisible();
});
