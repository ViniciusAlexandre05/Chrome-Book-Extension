import { test, expect, type Page } from '@playwright/test';

/** A new folder with one new notebook, open. */
const openNotebook = async (page: Page, folder: string) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ New folder' }).click();
  const form = page.getByRole('dialog', { name: 'New folder' });
  await form.getByLabel('Name').fill(folder);
  await form.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('tab', { name: 'Notebooks' }).click();
  await page.getByRole('button', { name: 'New notebook' }).click();
  await page
    .getByRole('dialog', { name: 'New notebook' })
    .getByRole('button', { name: 'Create' })
    .click();
  await expect(page.getByRole('dialog', { name: 'Notebook' }).getByText('p. 1 of 1')).toBeVisible();
};

const reopen = async (page: Page, folder: string) => {
  await page.reload();
  await page.getByRole('button', { name: new RegExp(folder) }).click();
  await page.getByRole('tab', { name: 'Notebooks' }).click();
  await page.getByRole('button', { name: /^Notebook/ }).click();
  await expect(page.getByRole('dialog', { name: 'Notebook' }).getByText('p. 1 of 1')).toBeVisible();
};

/** Clicks page 0 at a fraction of its width and of its first 400 px. */
const clickPage = async (page: Page, fx: number, fy: number) => {
  const box = await page.locator('.nb-page[data-page="0"]').boundingBox();
  if (!box) throw new Error('no page');
  await page.mouse.click(box.x + box.width * fx, box.y + Math.min(box.height, 400) * fy);
};

const boxes = (page: Page) => page.locator('.nb-page[data-page="0"] .nb-text');

test('notebook text: type, survive an immediate reload, move, delete', async ({ page }) => {
  await openNotebook(page, 'Typing');
  await page.getByRole('button', { name: 'Type text' }).click();
  await expect(page.locator('.nb-scroller')).toHaveAttribute('data-ink', 'text');

  // A click places a box, focused for typing.
  await clickPage(page, 0.2, 0.3);
  await expect(boxes(page)).toHaveCount(1);
  const input = boxes(page).getByRole('textbox', { name: 'Text' });
  await expect(input).toBeFocused();
  await page.keyboard.type('Newton: F = ma');
  await page.keyboard.press('Enter');
  await page.keyboard.type('second line');
  const h1 = (await input.boundingBox())?.height ?? 0;
  expect(h1).toBeGreaterThan(30); // grew to two lines

  // Esc leaves the box, not the notebook; nothing was drawn.
  await page.keyboard.press('Escape');
  await expect(input).not.toBeFocused();
  await expect(page.getByRole('dialog', { name: 'Notebook' })).toBeVisible();
  await expect(page.locator('.nb-page[data-page="0"]')).not.toHaveAttribute('data-ink-strokes');

  // Reload inside the save delay: the journal keeps the text.
  await reopen(page, 'Typing');
  await expect(boxes(page)).toHaveCount(1);
  await expect(boxes(page).getByRole('textbox')).toHaveValue('Newton: F = ma\nsecond line');

  // Move it by its handle; the place is kept.
  await page.getByRole('button', { name: 'Type text' }).click();
  const field = boxes(page).getByRole('textbox');
  await field.click();
  const before = await field.boundingBox();
  const handle = boxes(page).getByRole('button', { name: 'Move text' });
  const hb = await handle.boundingBox();
  if (!before || !hb) throw new Error('no box');
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + 80, hb.y + 60, { steps: 5 });
  await page.mouse.up();
  const after = await field.boundingBox();
  expect((after?.x ?? 0) - before.x).toBeGreaterThan(60);
  expect((after?.y ?? 0) - before.y).toBeGreaterThan(40);
  await reopen(page, 'Typing');
  const moved = await boxes(page).getByRole('textbox').boundingBox();
  expect(Math.abs((moved?.x ?? 0) - (after?.x ?? 0))).toBeLessThan(2);

  // Delete it.
  await page.getByRole('button', { name: 'Type text' }).click();
  await boxes(page).getByRole('textbox').click();
  await boxes(page).getByRole('button', { name: 'Delete text' }).click();
  await expect(boxes(page)).toHaveCount(0);
  await reopen(page, 'Typing');
  await expect(boxes(page)).toHaveCount(0);
});

test('notebook text: an empty box goes away; the pen writes over text', async ({ page }) => {
  await openNotebook(page, 'Blank');
  await page.getByRole('button', { name: 'Type text' }).click();
  await clickPage(page, 0.2, 0.3);
  await expect(boxes(page)).toHaveCount(1);
  await page.keyboard.press('Escape'); // left empty
  await expect(boxes(page)).toHaveCount(0);

  await clickPage(page, 0.2, 0.5);
  await page.keyboard.type('under the ink');
  await page.keyboard.press('Escape');

  // With the pen, a stroke across the text is ink, not a click into the box.
  await page.getByRole('button', { name: 'Pen', exact: true }).click();
  const field = await boxes(page).getByRole('textbox').boundingBox();
  if (!field) throw new Error('no box');
  const y = field.y + field.height / 2;
  await page.mouse.move(field.x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(field.x + i * 12, y + i * 2);
  await page.mouse.up();
  await expect
    .poll(() => page.locator('.nb-page[data-page="0"]').getAttribute('data-ink-strokes'))
    .toBe('1');
  await expect(boxes(page).getByRole('textbox')).not.toBeFocused();
});

test('notebook text: theme colors in every preset', async ({ page }) => {
  await openNotebook(page, 'Themes');
  await page.getByRole('button', { name: 'Type text' }).click();
  await clickPage(page, 0.2, 0.3);
  await page.keyboard.type('colors');
  await page.keyboard.press('Escape');
  for (const preset of ['paper', 'sepia', 'dusk', 'night']) {
    await page.goto(`/?theme=${preset}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', preset);
    await page.getByRole('button', { name: /Themes/ }).click();
    await page.getByRole('tab', { name: 'Notebooks' }).click();
    await page.getByRole('button', { name: /^Notebook/ }).click();
    const field = boxes(page).getByRole('textbox');
    await expect(field).toHaveValue('colors');
    // The text is the page's foreground token, resolved like any color.
    // e2e has no DOM types: the page's globals through a cast.
    const [color, expected] = await field.evaluate((el) => {
      type Styled = { style: { color: string }; remove(): void };
      const g = globalThis as unknown as {
        document: { createElement(tag: string): Styled };
        getComputedStyle(e: unknown): { color: string };
      };
      const probe = g.document.createElement('div');
      probe.style.color = 'var(--color-page-fg)';
      (el as unknown as { parentElement: { append(n: unknown): void } }).parentElement.append(
        probe,
      );
      const want = g.getComputedStyle(probe).color;
      probe.remove();
      return [g.getComputedStyle(el).color, want];
    });
    expect(color).toBe(expected);
  }
});
