import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { pagePainted } from '../serve-pdf.ts';

/** The user's own scanned book (gitignored); skipped when absent, e.g. in CI. */
const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/private');
const pdf = existsSync(DIR) ? readdirSync(DIR).find((f) => f.endsWith('.pdf')) : undefined;
test.skip(!pdf, 'no private book in fixtures/private/');
const pdfPath = path.join(DIR, pdf ?? '');

/** Labels the stored index has on a page (numbers only; no book text). */
async function indexedLabels(page: Page, pageIndex: number): Promise<string[]> {
  return page.evaluate(async (p) => {
    type Entry = { label: string; page: number };
    const idb = (
      globalThis as unknown as {
        indexedDB: {
          open(n: string): {
            result: {
              transaction(s: string): {
                objectStore(s: string): {
                  getAll(): { result: { entries: Entry[] }[]; onsuccess: (() => void) | null };
                };
              };
            };
            onsuccess: (() => void) | null;
          };
        };
      }
    ).indexedDB;
    return new Promise<string[]>((resolve) => {
      const req = idb.open('reader');
      req.onsuccess = () => {
        const all = req.result.transaction('equationIndex').objectStore('equationIndex').getAll();
        all.onsuccess = () =>
          resolve(
            all.result.flatMap((r) => r.entries.filter((e) => e.page === p).map((e) => e.label)),
          );
      };
    });
  }, pageIndex);
}

test('the scanned book is indexed with image + OCR: labels missing from its text layer are found', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    delete (globalThis as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open file…' }).click();
  await (await chooser).setFiles(pdfPath);
  await expect.poll(() => pagePainted(page, 0), { timeout: 20_000 }).toBe(true);
  // Go to the middle of chapter 2 so its pages are indexed first.
  await page.keyboard.press('g');
  await page.keyboard.type('41');
  await page.keyboard.press('Enter');
  // p. 43 (index 42) holds (2.40), absent from the OCR layer, and (2.43), garbled as "243".
  await expect
    .poll(() => indexedLabels(page, 42), { timeout: 90_000, intervals: [1000] })
    .toEqual(expect.arrayContaining(['2.40']));
  await expect
    .poll(() => indexedLabels(page, 43), { timeout: 30_000, intervals: [1000] })
    .toEqual(expect.arrayContaining(['2.43', '2.44']));
});
