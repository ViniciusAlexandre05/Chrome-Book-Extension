import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { FIXTURES, PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

test('the Library lists books read before and reopens them where the reader left off', async ({
  page,
}) => {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.keyboard.press('g');
  await page.keyboard.type('300');
  await page.keyboard.press('Enter');
  await expect.poll(() => pagePainted(page, 299)).toBe(true);
  await page.waitForTimeout(2600); // position save + thumbnail (made 2 s after open)

  // A fresh start (like after a browser restart): the start screen shows the Library.
  await page.goto('/');
  const book = page.getByRole('button', { name: /long-book/ });
  await expect(book).toContainText('p. 300 of 1000');
  await expect(book.locator('img')).toBeVisible(); // thumbnail
  await book.click();
  await expect.poll(() => pagePainted(page, 299)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('300');

  // "Library" goes back.
  await page.getByRole('button', { name: 'Library' }).click();
  await expect(page.getByRole('heading', { name: 'Recent books' })).toBeVisible();
});

test('dropping a PDF onto the reader opens it', async ({ page }) => {
  await page.goto('/');
  const bytes = [...readFileSync(path.join(FIXTURES, 'right-labels.pdf'))];
  await page.evaluate((data) => {
    const g = globalThis as unknown as {
      DataTransfer: new () => { items: { add(f: unknown): void } };
      File: new (parts: unknown[], name: string, opts: { type: string }) => unknown;
      DragEvent: new (
        type: string,
        init: { dataTransfer: unknown; bubbles: boolean; cancelable: boolean },
      ) => unknown;
      dispatchEvent(e: unknown): boolean;
    };
    const dt = new g.DataTransfer();
    dt.items.add(new g.File([new Uint8Array(data)], 'dropped.pdf', { type: 'application/pdf' }));
    for (const type of ['dragover', 'drop']) {
      g.dispatchEvent(new g.DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }
  }, bytes);
  // The title comes from the file name (the fixture has no metadata title).
  await expect(page.getByRole('heading', { name: 'dropped' })).toBeVisible();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
});
