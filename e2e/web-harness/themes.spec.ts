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
