import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// A recording stand-in for the Screen Wake Lock API: how many locks are held right now.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const g = globalThis as unknown as { __locks: { held: number; requests: number } };
    g.__locks = { held: 0, requests: 0 };
    const wakeLock = {
      request: async () => {
        g.__locks.requests++;
        g.__locks.held++;
        const sentinel = {
          released: false,
          release: async () => {
            if (sentinel.released) return;
            sentinel.released = true;
            g.__locks.held--;
          },
          addEventListener: () => {},
          removeEventListener: () => {},
        };
        return sentinel;
      },
    };
    Object.defineProperty(navigator, 'wakeLock', { value: wakeLock, configurable: true });
  });
  await servePdf(page, 'right-labels');
});

const locks = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __locks: { held: number } }).__locks.held);

test('keeps the screen on while a book is open; the setting turns it off and persists', async ({
  page,
}) => {
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect.poll(() => locks(page)).toBe(1);

  await page.getByRole('button', { name: 'Appearance' }).click();
  const dialog = page.getByRole('dialog', { name: 'Appearance' });
  const keepOn = dialog.getByLabel('Keep screen on');
  await expect(keepOn).toHaveValue('10'); // default: until 10 idle minutes
  // No rotation lock in a browser tab (only hosts that can lock it show it).
  await expect(dialog.getByRole('group', { name: 'Rotation' })).toHaveCount(0);

  await keepOn.selectOption({ label: 'Off' });
  await expect.poll(() => locks(page)).toBe(0);

  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.waitForTimeout(300);
  expect(await locks(page)).toBe(0);

  // Back on: held again right away.
  await page.getByRole('button', { name: 'Appearance' }).click();
  await dialog.getByLabel('Keep screen on').selectOption({ label: 'Until 30 min idle' });
  await expect.poll(() => locks(page)).toBe(1);
});

test('the library (no book open) does not keep the screen on', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /open/i }).first()).toBeVisible();
  await page.waitForTimeout(300);
  expect(await locks(page)).toBe(0);
});
