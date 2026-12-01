import { readFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { test, expect, type Page } from '@playwright/test';
import { FIXTURES } from '../serve-pdf.ts';

// T2.4.3c: images and other files in a folder. They're copied into the app's storage (the same
// content once), images open in a zoomable viewer, other files go to another app (in the browser:
// a download).

/** A real `width`×`height` RGB PNG, built here (no binary fixture to commit). */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0xc0)]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const PNG = png(4, 2);
const PY = Buffer.from('import numpy as np\nprint(np.eye(3))\n');

async function pickFiles(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add images or files…' }).click();
  await (await chooser).setFiles(files);
}

test('folder images and files: add, view, open, keep after reload, remove', async ({ page }) => {
  await page.addInitScript(() => {
    // The <input> and <a download> paths (Playwright can't drive File System Access pickers).
    const g = globalThis as { showOpenFilePicker?: unknown; showSaveFilePicker?: unknown };
    delete g.showOpenFilePicker;
    delete g.showSaveFilePicker;
  });
  await page.goto('/');
  await page.getByRole('button', { name: '+ New folder' }).click();
  await page.getByLabel('Name').fill('Robotics');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('No images or files in this folder yet.')).toBeVisible();

  await pickFiles(page, [
    { name: 'board.png', mimeType: 'image/png', buffer: PNG },
    { name: 'kinematics.py', mimeType: 'text/x-python', buffer: PY },
    {
      name: 'right-labels.pdf',
      mimeType: 'application/pdf',
      buffer: readFileSync(path.join(FIXTURES, 'right-labels.pdf')),
    },
  ]);
  const files = page.getByRole('list', { name: 'Images and files in Robotics' });
  await expect(files.getByRole('button', { name: /^board\.png/ })).toContainText(`${PNG.length} B`);
  await expect(files.getByRole('button', { name: /^kinematics\.py/ })).toBeVisible();
  // A PDF picked here still becomes a book.
  await expect(
    page.getByRole('list', { name: 'Books in Robotics' }).getByRole('button', {
      name: /^right-labels/,
    }),
  ).toBeVisible();

  // The image opens in the viewer, zooms, and closes with Esc.
  await files.getByRole('button', { name: /^board\.png/ }).click();
  const viewer = page.getByRole('dialog', { name: 'board.png' });
  const img = viewer.getByRole('img', { name: 'board.png' });
  await expect
    .poll(() => img.evaluate((el) => (el as unknown as { naturalWidth: number }).naturalWidth))
    .toBe(4);
  const before = await img.evaluate(
    (el) => (el as unknown as { style: { transform: string } }).style.transform,
  );
  await viewer.getByRole('button', { name: 'Zoom in' }).click();
  await expect
    .poll(() =>
      img.evaluate((el) => (el as unknown as { style: { transform: string } }).style.transform),
    )
    .not.toBe(before);
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);

  // Another file: no other apps in the browser, so it's saved (downloaded) with its own name.
  const download = page.waitForEvent('download');
  await files.getByRole('button', { name: /^kinematics\.py/ }).click();
  expect((await download).suggestedFilename()).toBe('kinematics.py');

  // Kept after a reload; the same image again is stored once and listed once.
  await page.reload();
  await page.getByRole('button', { name: /^Robotics/ }).click();
  await expect(files.getByRole('listitem')).toHaveCount(2);
  await pickFiles(page, [{ name: 'board.png', mimeType: 'image/png', buffer: PNG }]);
  await page.waitForTimeout(500);
  await expect(files.getByRole('listitem')).toHaveCount(2);

  // Removing takes it out of the folder.
  await files.getByRole('button', { name: 'Remove kinematics.py from Robotics' }).click();
  await expect(files.getByRole('button', { name: /^kinematics\.py/ })).toHaveCount(0);
  await expect(files.getByRole('listitem')).toHaveCount(1);
});
