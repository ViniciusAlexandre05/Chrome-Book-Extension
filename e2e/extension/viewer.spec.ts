import { test, expect } from './fixtures';

test('extension has the fixed dev ID', ({ extensionId }) => {
  expect(extensionId).toBe('ocodmjingndhjgiebkokhmcijeofkigh');
});

test('viewer page shows "Reader"', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/viewer.html`);
  await expect(page.getByRole('heading', { name: 'Reader' })).toBeVisible();
});
