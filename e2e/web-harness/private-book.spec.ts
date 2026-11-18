import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { firstPagePainted } from '../serve-pdf.ts';

/** The user's own scanned book (gitignored); skipped when absent, e.g. in CI. */
const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/private');
const pdf = existsSync(DIR) ? readdirSync(DIR).find((f) => f.endsWith('.pdf')) : undefined;

test.skip(!pdf, 'no private book in fixtures/private/');
const pdfPath = path.join(DIR, pdf ?? '');

test('the private scanned book (JBIG2) opens and renders its first page', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(() => {
    delete (globalThis as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open file…' }).click();
  await (await chooser).setFiles(pdfPath);
  await expect(page.getByLabel('Page number')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => firstPagePainted(page), { timeout: 15_000 }).toBe(true);
  expect(errors).toEqual([]);
});
