import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

/** A folder "Physics" holding the right-labels book and two notebooks, open on its screen. */
async function folderWithBookAndNotebooks(page: Page) {
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Library' }).click();
  await page.getByRole('button', { name: '+ New folder' }).click();
  const form = page.getByRole('dialog', { name: 'New folder' });
  await form.getByLabel('Name').fill('Physics');
  await form.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('button', { name: 'Split' })).toBeDisabled(); // nothing to split yet
  await page.getByRole('button', { name: 'Add books from library' }).click();
  const add = page.getByRole('dialog', { name: 'Add books from library' });
  await add.getByLabel('right-labels').check();
  await add.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('tab', { name: 'Notebooks' }).click();
  for (const title of ['Lecture notes', 'Exercises']) {
    await page.getByRole('button', { name: 'New notebook' }).click();
    const nb = page.getByRole('dialog', { name: 'New notebook' });
    await nb.getByLabel('Title').fill(title);
    await nb.getByRole('button', { name: 'Create' }).click();
    await page
      .getByRole('dialog', { name: title })
      .getByRole('button', { name: 'Close notebook' })
      .click();
  }
}

const notebookStrokes = (page: Page) =>
  page
    .locator('.folder-split [data-pane="notebook"] .nb-page[data-page="0"]')
    .getAttribute('data-ink-strokes');

test('folder split: book and notebook side by side, divider, pickers, remembered', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await folderWithBookAndNotebooks(page);
  await page.getByRole('button', { name: 'Split' }).click();

  const split = page.locator('.folder-split');
  await expect(split).toHaveAttribute('data-orientation', 'landscape');
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const notebookPane = page.getByRole('region', { name: 'Lecture notes' });
  await expect(notebookPane).toBeVisible();
  const bookBox = await page.locator('[data-pane="book"]').boundingBox();
  const nbBox = await page.locator('[data-pane="notebook"]').boundingBox();
  expect(bookBox && nbBox && nbBox.x > bookBox.x + bookBox.width - 1).toBe(true);
  expect(Math.abs((bookBox?.width ?? 0) - (nbBox?.width ?? 0))).toBeLessThan(4); // 50/50

  // Write in the notebook pane with the mouse; Ctrl+Z there undoes the notebook's ink.
  const sheet = notebookPane.locator('.nb-page[data-page="0"]');
  const s = await sheet.boundingBox();
  if (!s) throw new Error('no notebook page');
  await page.mouse.move(s.x + 60, s.y + 120);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(s.x + 60 + i * 12, s.y + 120 + i * 3);
  await page.mouse.up();
  await expect.poll(() => notebookStrokes(page)).toBe('1');
  await page.keyboard.press('Control+z');
  await expect.poll(() => notebookStrokes(page)).toBe(null);
  await page.keyboard.press('Control+y');
  await expect.poll(() => notebookStrokes(page)).toBe('1');

  // Drag the divider: the panes resize once it's let go.
  const divider = page.getByRole('separator');
  const d = await divider.boundingBox();
  if (!d) throw new Error('no divider');
  await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2);
  await page.mouse.down();
  await page.mouse.move(d.x + d.width / 2 + 200, d.y + d.height / 2, { steps: 6 });
  await expect(page.locator('.folder-split__guide')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.folder-split__guide')).toBeHidden();
  await expect(divider).toHaveAttribute('aria-valuenow', /^6[56]$/);

  // Keyboard: arrows step, Enter evens it out. Double tap evens it out too.
  await divider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(divider).toHaveAttribute('aria-valuenow', /^6[01]$/);
  await page.keyboard.press('Enter');
  await expect(divider).toHaveAttribute('aria-valuenow', '50');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuenow', '60');
  const d2 = await divider.boundingBox();
  if (!d2) throw new Error('no divider');
  await page.mouse.click(d2.x + d2.width / 2, d2.y + d2.height / 2);
  await page.mouse.click(d2.x + d2.width / 2, d2.y + d2.height / 2);
  await expect(divider).toHaveAttribute('aria-valuenow', '50');
  await page.keyboard.press('ArrowRight'); // 55, to see it remembered

  // Swap the notebook with the pane's picker.
  await page.getByRole('combobox', { name: 'Choose the notebook' }).selectOption({
    label: 'Exercises',
  });
  await expect(page.getByRole('region', { name: 'Exercises' })).toBeVisible();

  // Closing the notebook leaves the book, full screen; Library goes back to the folder.
  await page
    .getByRole('region', { name: 'Exercises' })
    .getByRole('button', { name: 'Close notebook' })
    .click();
  await expect(split).toHaveCount(0);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Library' }).click();
  await expect(page.getByRole('heading', { name: 'Physics' })).toBeVisible();

  // The folder remembers the split: same notebook and divider.
  await page.goto('/');
  await page.getByRole('button', { name: /Physics/ }).click();
  await page.getByRole('button', { name: 'Split' }).click();
  await expect(page.getByRole('region', { name: 'Exercises' })).toBeVisible();
  await expect(page.getByRole('separator')).toHaveAttribute('aria-valuenow', '55');
  // And the ink written in the split was kept, in its notebook.
  await page.getByRole('combobox', { name: 'Choose the notebook' }).selectOption({
    label: 'Lecture notes',
  });
  await expect.poll(() => notebookStrokes(page)).toBe('1');
});

test('folder split: top and bottom in portrait', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 960 });
  await folderWithBookAndNotebooks(page);
  await page.getByRole('button', { name: 'Split' }).click();
  await expect(page.locator('.folder-split')).toHaveAttribute('data-orientation', 'portrait');
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const bookBox = await page.locator('[data-pane="book"]').boundingBox();
  const nbBox = await page.locator('[data-pane="notebook"]').boundingBox();
  expect(bookBox && nbBox && nbBox.y >= bookBox.y + bookBox.height - 1).toBe(true);
  await expect(page.getByRole('separator')).toHaveAttribute('aria-orientation', 'horizontal');
});
