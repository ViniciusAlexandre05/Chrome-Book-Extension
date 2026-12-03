import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// T2.6.1c: Export data → a .bookdata file → Import data on another device (here: a fresh
// browser profile), merging folders, notebooks and their text.

const noPickers = async (page: Page) =>
  page.addInitScript(() => {
    // The <input> and <a download> paths (Playwright can't drive File System Access pickers).
    const g = globalThis as { showOpenFilePicker?: unknown; showSaveFilePicker?: unknown };
    delete g.showOpenFilePicker;
    delete g.showSaveFilePicker;
  });

test('export data, import it on another device', async ({ page, browser }) => {
  await noPickers(page);
  await page.goto('/');
  await page.getByRole('button', { name: '+ New folder' }).click();
  await page.getByLabel('Name').fill('Physics');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('tab', { name: 'Notebooks' }).click();
  await page.getByRole('button', { name: 'New notebook' }).click();
  const form = page.getByRole('dialog', { name: 'New notebook' });
  await form.getByLabel('Title').fill('Lecture 1');
  await form.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Type text' }).click();
  const sheet = await page.locator('.nb-page[data-page="0"]').boundingBox();
  if (!sheet) throw new Error('no page');
  await page.mouse.click(sheet.x + 120, sheet.y + 160);
  await page.keyboard.type('Newton: F = ma');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Close notebook' }).click(); // saves
  await page.getByRole('button', { name: '← All folders' }).click();

  // Export: the file is made, then saved (a download here).
  await page.getByRole('button', { name: 'Export data…' }).click();
  const panel = page.getByRole('dialog', { name: 'Export data' });
  await expect(panel).toContainText(/reader-data-\d{4}-\d{2}-\d{2}\.bookdata/);
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Save' }).click();
  const file = await (await download).path();
  const bytes = readFileSync(file);
  expect([bytes[0], bytes[1]]).toEqual([0x1f, 0x8b]); // gzip

  // Another device: empty, then everything arrives.
  const other = await browser.newContext();
  const tablet = await other.newPage();
  await noPickers(tablet);
  await tablet.goto('/');
  await expect(tablet.getByRole('button', { name: /Physics/ })).toHaveCount(0);
  const chooser = tablet.waitForEvent('filechooser');
  await tablet.getByRole('button', { name: 'Import data…' }).click();
  await (
    await chooser
  ).setFiles({ name: 'data.bookdata', mimeType: 'application/gzip', buffer: bytes });
  await expect(tablet.getByText(/^Imported .*1 folder.*1 notebook/)).toBeVisible();
  await tablet.getByRole('button', { name: /Physics/ }).click();
  await tablet.getByRole('tab', { name: 'Notebooks' }).click();
  await tablet.getByRole('button', { name: /^Lecture 1/ }).click();
  await expect(tablet.locator('.nb-page[data-page="0"] .nb-text textarea')).toHaveValue(
    'Newton: F = ma',
  );
  await tablet.getByRole('button', { name: 'Close notebook' }).click();

  // Importing the same file again changes nothing.
  await tablet.getByRole('button', { name: '← All folders' }).click();
  const again = tablet.waitForEvent('filechooser');
  await tablet.getByRole('button', { name: 'Import data…' }).click();
  await (
    await again
  ).setFiles({ name: 'data.bookdata', mimeType: 'application/gzip', buffer: bytes });
  await expect(tablet.getByText('Nothing new: this device already had all of it.')).toBeVisible();
  await expect(tablet.getByRole('button', { name: /Physics/ })).toHaveCount(1);

  // Not a bundle: a calm message, nothing changed.
  const wrong = tablet.waitForEvent('filechooser');
  await tablet.getByRole('button', { name: 'Import data…' }).click();
  await (
    await wrong
  ).setFiles({
    name: 'notes.bookdata',
    mimeType: 'application/gzip',
    buffer: Buffer.from('hello'),
  });
  await expect(
    tablet.getByText('“notes.bookdata” isn’t reader data (a .bookdata file).'),
  ).toBeVisible();
  await other.close();
});
