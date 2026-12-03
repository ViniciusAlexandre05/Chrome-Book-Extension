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

/** Pins equation `label` as a window (Ctrl+E in the book pane, Shift+Enter). */
async function pin(page: Page, label: string) {
  await page
    .locator('[data-pane="book"] .page-scroller')
    .first()
    .click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+e');
  await page.keyboard.type(label);
  await expect(
    page.getByRole('dialog', { name: 'Go to equation' }).getByRole('option').first(),
  ).toContainText(`(${label})`);
  await page.keyboard.press('Shift+Enter');
  const win = page.getByRole('dialog', { name: `Equation (${label})` });
  await expect(win).toBeVisible();
  return win;
}

const embeds = (page: Page) =>
  page.locator('[data-pane="notebook"] .nb-page[data-page="0"] .nb-embed');

test('equation drag-in: drag from a window onto the notebook, tap to go there, remove', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await folderWithBookAndNotebooks(page);
  await page.getByRole('button', { name: 'Split' }).click();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.getByRole('region', { name: 'Lecture notes' })).toBeVisible();

  // In a split, the window has a handle.
  const win = await pin(page, '4.43');
  const handle = win.getByRole('button', { name: 'Add to the notebook' });
  const h = await handle.boundingBox();
  const sheet = await page.locator('[data-pane="notebook"] .nb-page[data-page="0"]').boundingBox();
  if (!h || !sheet) throw new Error('no handle or page');
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(sheet.x + 200, sheet.y + 200, { steps: 8 });
  await expect(page.locator('.eq-drag-ghost')).toHaveText('(4.43)');
  await expect(page.locator('[data-pane="notebook"] .nb-scroller')).toHaveAttribute(
    'data-drop-over',
    '',
  );
  await page.mouse.up();
  await expect(page.locator('.eq-drag-ghost')).toHaveCount(0);
  await expect(embeds(page)).toHaveCount(1);
  const embed = embeds(page).first();
  await expect(embed).toHaveAttribute('data-state', 'here');
  await expect(embed.locator('.nb-embed__tag')).toHaveText(/^\(4\.43\) · p\. \d+$/);
  // Its crop is drawn from the book's cache.
  await expect
    .poll(() => embed.locator('canvas').evaluate((c) => (c as unknown as { width: number }).width))
    .toBeGreaterThan(50);
  // Centered where it was dropped.
  const eb = await embed.boundingBox();
  expect(Math.abs((eb?.x ?? 0) + (eb?.width ?? 0) / 2 - (sheet.x + 200))).toBeLessThan(3);

  // A tap on the handle adds one in the middle of the notebook's view.
  await handle.click();
  await expect(page.getByText('Added (4.43) to the notebook.')).toBeVisible();
  await expect(embeds(page)).toHaveCount(2);

  // Tap the embed: the book pane jumps to the equation; ↩ Return comes back.
  await page
    .getByRole('dialog', { name: 'Equation (4.43)' })
    .getByRole('button', { name: 'Close equation (4.43)' })
    .click();
  await page
    .locator('[data-pane="book"] .page-scroller')
    .first()
    .evaluate((el) => (el.scrollTop = 0));
  await embed.click();
  await expect(
    page.locator('[data-pane="book"]').getByRole('button', { name: 'Return' }),
  ).toBeEnabled();

  // Survives an immediate reload (journal), then remove one with its button.
  await page.goto('/'); // (a reload would reopen the ?file= book)
  await page.getByRole('button', { name: /Physics/ }).click();
  await page.getByRole('button', { name: 'Split' }).click();
  await expect(embeds(page)).toHaveCount(2);
  await embeds(page).first().focus();
  await embeds(page)
    .first()
    .getByRole('button', { name: /^Remove equation/ })
    .click();
  await expect(embeds(page)).toHaveCount(1);
  await page.goto('/'); // (a reload would reopen the ?file= book)
  await page.getByRole('button', { name: /Physics/ }).click();
  await page.getByRole('tab', { name: 'Notebooks' }).click();
  // Opened alone, the embed shows its tag (no book beside it to draw from).
  await page.getByRole('button', { name: /^Lecture notes/ }).click();
  const alone = page.locator('.nb-page[data-page="0"] .nb-embed');
  await expect(alone).toHaveCount(1);
  await expect(alone).toHaveAttribute('data-state', 'away');
  await expect(alone.locator('.nb-embed__tag')).toHaveText('(4.43) · PDF p. 1');
});

test('snip into a notebook: the snip panel adds a linked image embed', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await folderWithBookAndNotebooks(page);
  await page.getByRole('button', { name: 'Split' }).click();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const book = page.locator('[data-pane="book"]');
  await book.getByRole('button', { name: 'Ink', exact: true }).click();
  await book
    .getByRole('group', { name: 'Ink tools' })
    .getByRole('button', { name: 'Snip' })
    .click();
  const p = await book.locator('.page-scroller__page[data-page="0"]').boundingBox();
  if (!p) throw new Error('no page');
  await page.mouse.move(p.x + p.width * 0.2, p.y + 150);
  await page.mouse.down();
  await page.mouse.move(p.x + p.width * 0.8, p.y + 260, { steps: 6 });
  await page.mouse.up();
  const panel = page.getByRole('dialog', { name: 'Snip of page 1' });
  await expect(panel.getByRole('img', { name: 'Snip of page 1' })).toBeVisible();
  await panel.getByRole('button', { name: 'Add to notebook' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByText('Snip added to the notebook.')).toBeVisible();

  const embed = embeds(page).first();
  await expect(embeds(page)).toHaveCount(1);
  await expect(embed).toHaveAttribute('aria-label', /^Snip from p\. 1\. Go to it in the book$/);
  await expect(embed.locator('.nb-embed__tag')).toHaveText('p. 1');
  await expect
    .poll(() => embed.locator('canvas').evaluate((c) => (c as unknown as { width: number }).width))
    .toBeGreaterThan(100);

  // Outside a split the panel has no such button.
  await page
    .getByRole('region', { name: 'Lecture notes' })
    .getByRole('button', { name: 'Close notebook' })
    .click();
  await page.locator('.page-scroller__page[data-page="0"]').waitFor();
  const tools = page.getByRole('group', { name: 'Ink tools' });
  if (!(await tools.isVisible()))
    await page.getByRole('button', { name: 'Ink', exact: true }).click();
  await tools.getByRole('button', { name: 'Snip' }).click();
  const q = await page.locator('.page-scroller__page[data-page="0"]').boundingBox();
  if (!q) throw new Error('no page');
  await page.mouse.move(q.x + q.width * 0.2, q.y + 150);
  await page.mouse.down();
  await page.mouse.move(q.x + q.width * 0.8, q.y + 260, { steps: 6 });
  await page.mouse.up();
  const alone = page.getByRole('dialog', { name: 'Snip of page 1' });
  await expect(alone.getByRole('button', { name: 'Save image' })).toBeVisible();
  await expect(alone.getByRole('button', { name: 'Add to notebook' })).toHaveCount(0);
});
