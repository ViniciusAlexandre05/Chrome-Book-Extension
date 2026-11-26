import { test, expect } from '@playwright/test';
import { THEME_PRESET_IDS, THEME_PRESETS, parseHex } from '../../packages/core/src/index.ts';

const rgb = (hex: string) => `rgb(${parseHex(hex).join(', ')})`;

for (const id of THEME_PRESET_IDS) {
  test(`theme preset "${id}" recolors the UI`, async ({ page }) => {
    const t = THEME_PRESETS[id];
    await page.goto(`/?theme=${id}`);
    await expect(page.getByRole('heading', { name: 'Reader' })).toBeVisible();
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', id);
    await expect(page.locator('body')).toHaveCSS('background-color', rgb(t.ui.background));
    await expect(page.locator('body')).toHaveCSS('color', rgb(t.ui.text));
    await expect(page.getByRole('button', { name: 'Open file…' })).toHaveCSS(
      'background-color',
      rgb(t.ui.surface),
    );
  });
}

test('an unknown ?theme= falls back to Paper instead of breaking', async ({ page }) => {
  await page.goto('/?theme=neon');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');
});

test('the book bar and sidebar follow every preset', async ({ page }) => {
  const { servePdf, PDF_ORIGIN } = await import('../serve-pdf.ts');
  await servePdf(page, 'long-book');
  for (const id of THEME_PRESET_IDS) {
    const t = THEME_PRESETS[id];
    await page.goto(`/?theme=${id}&file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
    await page.getByRole('button', { name: 'Contents' }).click();
    await expect(page.locator('.book-view__bar')).toHaveCSS('background-color', rgb(t.ui.surface));
    await expect(page.locator('.book-view__sidebar')).toHaveCSS(
      'background-color',
      rgb(t.ui.surface),
    );
    await expect(page.getByRole('button', { name: 'Chapter 1', exact: true })).toHaveCSS(
      'color',
      rgb(t.ui.text),
    );
    // Toggled on: accent text on a soft accent tint (toolbar review, 2026-11-26).
    await expect(page.getByRole('button', { name: 'Contents' })).toHaveCSS(
      'color',
      rgb(t.ui.accent),
    );
  }
});
