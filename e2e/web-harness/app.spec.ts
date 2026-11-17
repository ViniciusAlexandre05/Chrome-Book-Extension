import { test, expect } from '@playwright/test';

test('web harness shows "Reader"', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reader' })).toBeVisible();
});

test('"Open file…" goes through the Platform and reports the file', async ({ page }) => {
  // Playwright can't drive the native File System Access picker, so exercise the
  // <input type=file> fallback, which it can.
  await page.addInitScript(() => {
    // globalThis, not window: this file is typechecked without the DOM lib.
    delete (globalThis as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open file…' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'tiny.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\n%%EOF\n'),
  });
  await expect(page.getByRole('status')).toHaveText('tiny.pdf · 15 bytes');
  await expect(page.getByRole('status')).toHaveAttribute('data-device-class', 'desktop');
});
