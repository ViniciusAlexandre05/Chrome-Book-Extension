import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { FIXTURES, PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

test('folders: create, add a library book, open it from the folder, edit, remove, delete', async ({
  page,
}) => {
  // A book in the library first.
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Library' }).click();

  // Create: straight into the new, empty folder.
  await page.getByRole('button', { name: '+ New folder' }).click();
  const form = page.getByRole('dialog', { name: 'New folder' });
  await expect(form.getByLabel('Name')).toBeFocused();
  await expect(form.getByRole('button', { name: 'Create' })).toBeDisabled();
  await form.getByLabel('Name').fill('Robotics');
  await form.getByLabel('Color 3').check();
  await form.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Robotics' })).toBeVisible();
  await expect(page.getByText('No books in this folder yet.')).toBeVisible();

  // Add from the library.
  await page.getByRole('button', { name: 'Add books from library' }).click();
  const add = page.getByRole('dialog', { name: 'Add books from library' });
  await add.getByLabel('right-labels').check();
  await add.getByRole('button', { name: 'Add' }).click();
  const books = page.getByRole('list', { name: 'Books in Robotics' });
  await expect(books.getByRole('button', { name: /^right-labels/ })).toBeVisible();

  // Open from the folder; "Library" in the reader comes back to the folder.
  await books.getByRole('button', { name: /^right-labels/ }).click();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Library' }).click();
  await expect(page.getByRole('heading', { name: 'Robotics' })).toBeVisible();

  // The card, after a fresh start too.
  await page.goto('/'); // (a reload would reopen the ?file= book)
  const card = page.getByRole('button', { name: /Robotics/ });
  await expect(card).toContainText('1 book');
  await expect(card).toContainText('Opened Today');
  await card.click();

  // Edit: rename.
  await page.getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit folder' });
  await edit.getByLabel('Name').fill('Robotics II');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Robotics II' })).toBeVisible();
  // Esc cancels a form.
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Edit folder' })).toHaveCount(0);

  // Remove the book from the folder: it stays in the library.
  await page.getByRole('button', { name: 'Remove right-labels from Robotics II' }).click();
  await expect(page.getByText('No books in this folder yet.')).toBeVisible();
  await page.getByRole('button', { name: '← All folders' }).click();
  await expect(page.getByRole('button', { name: /Robotics II/ })).toContainText('Empty');
  await expect(
    page
      .getByRole('region', { name: 'Recent books' })
      .getByRole('button', { name: /^right-labels/ }),
  ).toBeVisible();

  // Delete the folder (asks first).
  await page.getByRole('button', { name: /Robotics II/ }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete “Robotics II”?' });
  await expect(confirm).toContainText('Its books stay in your library');
  await confirm.getByRole('button', { name: 'Delete folder' }).click();
  await expect(page.getByRole('button', { name: /Robotics II/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^right-labels/ })).toBeVisible();
});

test('folders: "Add PDFs…" adds several picked files as library books, without opening them', async ({
  page,
}) => {
  await page.addInitScript(() => {
    // The <input multiple> path (Playwright drives it; File System Access it can't).
    delete (globalThis as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await page.goto('/');
  await page.getByRole('button', { name: '+ New folder' }).click();
  await page.getByLabel('Name').fill('Papers');
  await page.getByRole('button', { name: 'Create' }).click();

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add PDFs…' }).click();
  const files = await chooser;
  expect(files.isMultiple()).toBe(true);
  await files.setFiles([
    ...['right-labels', 'references'].map((n) => ({
      name: `${n}.pdf`,
      mimeType: 'application/pdf',
      buffer: readFileSync(path.join(FIXTURES, `${n}.pdf`)),
    })),
    { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') },
  ]);
  const list = page.getByRole('list', { name: 'Books in Papers' });
  await expect(list.getByRole('button', { name: /^right-labels/ })).toContainText('Not opened yet');
  await expect(list.getByRole('button', { name: /^references/ })).toBeVisible();
  await expect(page.getByText('One file couldn’t be added')).toBeVisible();
  // Nothing was opened: still on the folder, and the card counts both.
  await page.getByRole('button', { name: '← All folders' }).click();
  await expect(page.getByRole('button', { name: /^Papers/ })).toContainText('2 books');
});
