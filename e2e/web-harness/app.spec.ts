import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { FIXTURES, PDF_ORIGIN, firstPageLuma, firstPagePainted, servePdf } from '../serve-pdf.ts';

test('web harness shows "Reader"', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reader' })).toBeVisible();
});

test('"Open file…" opens a PDF and renders its first page', async ({ page }) => {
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
    name: 'right-labels.pdf',
    mimeType: 'application/pdf',
    buffer: readFileSync(path.join(FIXTURES, 'right-labels.pdf')),
  });
  await expect(page.getByRole('heading', { name: 'right-labels' })).toBeVisible();
  await expect.poll(() => firstPagePainted(page)).toBe(true);
});

test('?file= opens a web PDF by ranges, without downloading it whole', async ({ page }) => {
  const ranges = await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect(page.getByText('1000 pages')).toBeVisible();
  await expect.poll(() => firstPagePainted(page)).toBe(true);
  expect(ranges).not.toContain('all');
});

test('a file that is not a PDF shows a calm error', async ({ page }) => {
  await page.addInitScript(() => {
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
  await expect(page.getByRole('status')).toHaveText(/Couldn't open tiny\.pdf/);
  await expect(page.getByRole('status')).toHaveAttribute('data-device-class', 'desktop');
});

test('pages are recolored by the theme (Night dark, Paper light)', async ({ page }) => {
  await servePdf(page, 'right-labels');
  const file = encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`);
  await page.goto(`/?theme=night&file=${file}`);
  await expect.poll(() => firstPagePainted(page)).toBe(true);
  expect(await firstPageLuma(page)).toBeLessThan(60);
  await page.goto(`/?theme=paper&file=${file}`);
  await expect.poll(() => firstPagePainted(page)).toBe(true);
  expect(await firstPageLuma(page)).toBeGreaterThan(200);
});
