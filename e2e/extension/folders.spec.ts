import { test, expect } from './fixtures';
import { PDF_ORIGIN, firstPagePainted, servePdf } from '../serve-pdf.ts';

// 2.x (§9.5): folders, notebooks and the book + notebook split in the Chrome extension, which
// shares the start screen with the Android app.

test('extension: a folder with a book and a notebook, typed text, split screen', async ({
  context,
  extensionId,
}) => {
  await servePdf(context, 'right-labels');
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(
    `chrome-extension://${extensionId}/viewer.html?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`,
  );
  await expect.poll(() => firstPagePainted(page)).toBe(true);
  await page.getByRole('button', { name: 'Library' }).click();

  await page.getByRole('button', { name: '+ New folder' }).click();
  const form = page.getByRole('dialog', { name: 'New folder' });
  await form.getByLabel('Name').fill('Robotics');
  await form.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Add books from library' }).click();
  const add = page.getByRole('dialog', { name: 'Add books from library' });
  await add.getByLabel('right-labels').check();
  await add.getByRole('button', { name: 'Add' }).click();

  await page.getByRole('tab', { name: 'Notebooks' }).click();
  await page.getByRole('button', { name: 'New notebook' }).click();
  await page
    .getByRole('dialog', { name: 'New notebook' })
    .getByRole('button', { name: 'Create' })
    .click();
  await page.getByRole('button', { name: 'Type text' }).click();
  const sheet = await page.locator('.nb-page[data-page="0"]').boundingBox();
  if (!sheet) throw new Error('no notebook page');
  await page.mouse.click(sheet.x + 120, sheet.y + 160);
  await page.keyboard.type('Denavit–Hartenberg');
  await page.getByRole('button', { name: 'Close notebook' }).click();

  // Split: the book and the notebook side by side, the text kept.
  await page.getByRole('button', { name: 'Split' }).click();
  await expect(page.locator('.folder-split')).toBeVisible();
  await expect.poll(() => firstPagePainted(page)).toBe(true);
  await expect(page.locator('[data-pane="notebook"] .nb-text textarea')).toHaveValue(
    'Denavit–Hartenberg',
  );
});

// A 1×1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64',
);

test('extension: folder images are stored and open in the viewer', async ({
  context,
  extensionId,
}) => {
  await context.addInitScript(() => {
    delete (globalThis as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/viewer.html`);
  await page.getByRole('button', { name: '+ New folder' }).click();
  await page.getByLabel('Name').fill('Lab');
  await page.getByRole('button', { name: 'Create' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add images or files…' }).click();
  await (await chooser).setFiles({ name: 'board.png', mimeType: 'image/png', buffer: PNG });
  const files = page.getByRole('list', { name: 'Images and files in Lab' });
  await files.getByRole('button', { name: /^board\.png/ }).click();
  await expect(
    page.getByRole('dialog', { name: 'board.png' }).getByRole('img', { name: 'board.png' }),
  ).toBeVisible();
});
