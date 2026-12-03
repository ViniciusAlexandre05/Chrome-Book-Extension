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

test('writing on a folder image: draw, undo, survive an immediate reload; the mouse pans until drawing is on', async ({
  page,
}) => {
  await page.addInitScript(() => {
    delete (globalThis as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await page.goto('/');
  await page.getByRole('button', { name: '+ New folder' }).click();
  await page.getByLabel('Name').fill('Lab');
  await page.getByRole('button', { name: 'Create' }).click();
  await pickFiles(page, [{ name: 'whiteboard.png', mimeType: 'image/png', buffer: png(800, 500) }]);
  const files = page.getByRole('list', { name: 'Images and files in Lab' });
  const open = async () => {
    await files.getByRole('button', { name: /^whiteboard\.png/ }).click();
    const viewer = page.getByRole('dialog', { name: 'whiteboard.png' });
    await expect(viewer.getByRole('img', { name: 'whiteboard.png' })).toBeVisible();
    return viewer;
  };
  const strokes = () => page.locator('.image-viewer__surface').getAttribute('data-ink-strokes');
  const viewer = await open();
  const img = viewer.getByRole('img', { name: 'whiteboard.png' });
  const scribble = async () => {
    const b = await img.boundingBox();
    if (!b) throw new Error('no image');
    await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.4);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++)
      await page.mouse.move(b.x + b.width * 0.3 + i * 12, b.y + b.height * 0.4 + i * 3);
    await page.mouse.up();
  };

  // The mouse pans until "Draw with the mouse" is on: no ink.
  await scribble();
  expect(await strokes()).toBeNull();
  await viewer.getByRole('button', { name: 'Pen', exact: true }).click(); // picks the pen, draws
  await scribble();
  await expect.poll(strokes).toBe('1');
  await scribble();
  await expect.poll(strokes).toBe('2');
  await page.keyboard.press('Control+z');
  await expect.poll(strokes).toBe('1');
  // Painted on the screen-sized ink canvas, in the theme's pen color.
  const painted = await page.locator('.image-viewer__ink').evaluate((c) => {
    const canvas = c as unknown as {
      width: number;
      height: number;
      getContext(t: '2d'): { getImageData(...a: number[]): { data: Uint8ClampedArray } };
    };
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if ((d[i] ?? 0) > 0) n++;
    return n;
  });
  expect(painted).toBeGreaterThan(50);
  // Above the photo (React inserts the <img> after the canvases once it loads).
  await expect(page.locator('.image-viewer__ink')).toHaveCSS('z-index', '1');

  // Reload inside the save delay: the journal keeps the stroke.
  await page.reload();
  await page.getByRole('button', { name: /Lab/ }).click();
  await open();
  await expect.poll(strokes).toBe('1');
  // Ink is per image: closing and reopening keeps it, and Esc closes as before.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'whiteboard.png' })).toHaveCount(0);
  await open();
  await expect.poll(strokes).toBe('1');
});
