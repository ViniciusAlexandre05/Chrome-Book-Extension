import { test, expect } from '@playwright/test';

test('web harness shows "Reader"', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reader' })).toBeVisible();
});
