import { test, expect } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T1.7.1: every option in one panel, live, for this book or all books.

test('settings screen: this book vs all books, live, reset', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'All settings…' }).click();
  const panel = page.getByRole('dialog', { name: 'Settings' });
  await expect(panel).toBeVisible();
  for (const s of [
    'Theme',
    'Page layout',
    'Page image',
    'Equations',
    'Ink',
    'Markers',
    'Interface',
    'Input',
  ])
    await expect(panel.getByRole('region', { name: s })).toBeVisible();

  // This book (the default with a book open): two pages side by side, live.
  await expect(panel.getByLabel('This book')).toBeChecked();
  const pages = panel.locator('[data-setting="page.spread"]');
  await pages.getByRole('combobox').selectOption('spread');
  const top = (i: number) =>
    page
      .locator(`.page-scroller__page[data-page="${i}"]`)
      .evaluate((el) => el.getBoundingClientRect().top);
  await expect.poll(async () => (await top(1)) - (await top(0))).toBe(0);
  await expect(pages).toContainText('This book’s own value');
  // A setting for every book says so.
  await expect(panel.locator('[data-setting="ui.scale"]')).toContainText('For all books');

  // Reset: back to the all-books value.
  await pages.getByRole('button', { name: 'Use the all-books value: Pages' }).click();
  await expect(pages).not.toContainText('This book’s own value');
  await expect.poll(async () => (await top(1)) > (await top(0))).toBe(true);

  // All books: the theme, live; conditional fields appear with their switch.
  await panel.getByLabel('All books').check();
  await panel.locator('[data-setting="theme.preset"]').getByRole('combobox').selectOption('night');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
  await expect(panel.locator('[data-setting="theme.darkSchedule.from"]')).toHaveCount(0);
  await panel.getByLabel('Dark theme on a schedule').check();
  await expect(panel.locator('[data-setting="theme.darkSchedule.from"]')).toBeVisible();

  // The shortcuts list opens from Input; Esc closes the panel.
  await panel.getByRole('button', { name: 'Keyboard shortcuts…' }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page
    .getByRole('dialog', { name: 'Keyboard shortcuts' })
    .getByRole('button', { name: 'Close' })
    .click();
  await panel.focus();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

test('settings screen from the start screen: no book scope', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'All settings…' }).click();
  const panel = page.getByRole('dialog', { name: 'Settings' });
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('This book')).toHaveCount(0);
});
