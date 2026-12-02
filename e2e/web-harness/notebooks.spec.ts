import { test, expect, type Page } from '@playwright/test';

const newFolder = async (page: Page, name: string) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ New folder' }).click();
  const form = page.getByRole('dialog', { name: 'New folder' });
  await form.getByLabel('Name').fill(name);
  await form.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await page.getByRole('tab', { name: 'Notebooks' }).click();
};

/** A short mouse stroke across the middle of notebook page `index` (0-based). */
const scribble = async (page: Page, index: number) => {
  const sheet = page.locator(`.nb-page[data-page="${index}"]`);
  await sheet.scrollIntoViewIfNeeded();
  const box = await sheet.boundingBox();
  if (!box) throw new Error('no page');
  const x = box.x + box.width * 0.3;
  const y = box.y + Math.min(box.height, 400) * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x + i * 15, y + i * 4);
  await page.mouse.up();
};

const strokes = (page: Page, index: number) =>
  page.locator(`.nb-page[data-page="${index}"]`).getAttribute('data-ink-strokes');

test('notebooks: create in a folder, write with the mouse, survive an immediate reload', async ({
  page,
}) => {
  await newFolder(page, 'Physics');
  await expect(page.getByText('No notebooks yet.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'New notebook' }).click();
  const form = page.getByRole('dialog', { name: 'New notebook' });
  await expect(form.getByLabel('Title')).toHaveValue('Notebook');
  await form.getByLabel('Title').fill('Lecture 1');
  await form.getByLabel('Grid').check();
  await form.getByRole('button', { name: 'Create' }).click();

  // Opens straight away, on its first page, ready to write.
  const view = page.getByRole('dialog', { name: 'Lecture 1' });
  await expect(view).toBeVisible();
  await expect(view.getByText('p. 1 of 1')).toBeVisible();
  await expect(page.locator('.nb-scroller')).toHaveAttribute('data-template', 'grid');
  await scribble(page, 0);
  await expect.poll(() => strokes(page, 0)).toBe('1');

  // Reload inside the save delay: the journal keeps the stroke.
  await page.reload();
  await page.getByRole('button', { name: /Physics/ }).click();
  await page.getByRole('tab', { name: 'Notebooks' }).click();
  const list = page.getByRole('list', { name: 'Notebooks in Physics' });
  await expect(list.getByRole('button', { name: /^Lecture 1/ })).toContainText('Grid');
  await list.getByRole('button', { name: /^Lecture 1/ }).click();
  await expect.poll(() => strokes(page, 0)).toBe('1');

  // Undo from the toolbar and Ctrl+Z.
  await scribble(page, 0);
  await expect.poll(() => strokes(page, 0)).toBe('2');
  await page.keyboard.press('Control+z');
  await expect.poll(() => strokes(page, 0)).toBe('1');

  // Esc closes; the folder card counts it.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Lecture 1' })).toHaveCount(0);
  await page.getByRole('button', { name: '← All folders' }).click();
  await expect(page.getByRole('button', { name: /Physics/ })).toContainText('1 notebook');
});

test('notebooks: add and delete pages; ink follows its page', async ({ page }) => {
  await newFolder(page, 'Maths');
  await page.getByRole('button', { name: 'New notebook' }).click();
  await page
    .getByRole('dialog', { name: 'New notebook' })
    .getByRole('button', { name: 'Create' })
    .click();
  const view = page.getByRole('dialog', { name: 'Notebook' });
  await expect(view.getByText('p. 1 of 1')).toBeVisible();
  await expect(page.locator('.nb-scroller')).toHaveAttribute('data-template', 'lined');

  await view.getByRole('button', { name: 'Add page' }).click();
  await expect(view.getByText('p. 2 of 2')).toBeVisible(); // scrolled to the new page
  await scribble(page, 1);
  await expect.poll(() => strokes(page, 1)).toBe('1');

  // Delete page 1 (asks first): page 2 and its ink become page 1.
  await page.locator('.nb-scroller').evaluate((el) => (el.scrollTop = 0));
  await expect(view.getByText('p. 1 of 2')).toBeVisible();
  await view.getByRole('button', { name: 'Delete page' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete page' });
  await confirm.getByRole('button', { name: 'Delete page' }).click();
  await expect(view.getByText('p. 1 of 1')).toBeVisible();
  await expect.poll(() => strokes(page, 0)).toBe('1');

  // And after a reload.
  await page.reload();
  await page.getByRole('button', { name: /Maths/ }).click();
  await page.getByRole('tab', { name: 'Notebooks' }).click();
  await page.getByRole('button', { name: /^Notebook/ }).click();
  await expect(page.getByRole('dialog', { name: 'Notebook' }).getByText('p. 1 of 1')).toBeVisible();
  await expect.poll(() => strokes(page, 0)).toBe('1');
});

test('notebooks: pages are virtualized; rename and delete', async ({ page }) => {
  await newFolder(page, 'Chem');
  await page.getByRole('button', { name: 'New notebook' }).click();
  await page.getByRole('dialog', { name: 'New notebook' }).getByLabel('Blank').check();
  await page
    .getByRole('dialog', { name: 'New notebook' })
    .getByRole('button', { name: 'Create' })
    .click();
  const view = page.getByRole('dialog', { name: 'Notebook' });
  for (let i = 2; i <= 12; i++) {
    await view.getByRole('button', { name: 'Add page' }).click();
    await expect(view.getByText(`p. ${i} of ${i}`)).toBeVisible();
  }
  expect(await page.locator('.nb-page').count()).toBeLessThanOrEqual(5);
  await page.locator('.nb-scroller').evaluate((el) => (el.scrollTop = 0));
  await expect(view.getByText('p. 1 of 12')).toBeVisible();
  expect(await page.locator('.nb-page').count()).toBeLessThanOrEqual(5);
  await view.getByRole('button', { name: 'Close notebook' }).click();

  // Rename.
  await page.getByRole('button', { name: 'Rename Notebook' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename notebook' });
  await expect(rename.getByLabel('Grid')).toHaveCount(0); // the paper stays
  await rename.getByLabel('Title').fill('Reactions');
  await page.keyboard.press('Enter');
  const list = page.getByRole('list', { name: 'Notebooks in Chem' });
  await expect(list.getByRole('button', { name: /^Reactions/ })).toBeVisible();

  // Delete (asks first).
  await page.getByRole('button', { name: 'Delete Reactions' }).click();
  await page
    .getByRole('alertdialog', { name: 'Delete “Reactions”?' })
    .getByRole('button', { name: 'Delete notebook' })
    .click();
  await expect(page.getByText('No notebooks yet.', { exact: false })).toBeVisible();
});
