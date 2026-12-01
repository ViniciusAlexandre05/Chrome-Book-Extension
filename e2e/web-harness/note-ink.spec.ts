import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

const open = async (page: Page) => {
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.getByText('24 equations', { exact: true })).toBeVisible({ timeout: 30_000 });
};

const pin = async (page: Page, label: string) => {
  await page.keyboard.press('Control+e');
  await page.keyboard.type(label);
  await expect(
    page.getByRole('dialog', { name: 'Go to equation' }).getByRole('option').first(),
  ).toContainText(`(${label})`);
  await page.keyboard.press('Shift+Enter');
  const win = page.getByRole('dialog', { name: `Equation (${label})` });
  await expect(win).toBeVisible();
  return win;
};

/** Painted pixels on the note's handwriting canvas (alpha > 0). */
const inked = (page: Page, label: string) =>
  page.getByRole('img', { name: `Handwritten note for (${label})` }).evaluate((el) => {
    const c = el as unknown as {
      width: number;
      height: number;
      getContext(t: '2d'): {
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      } | null;
    };
    const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    if (d) for (let i = 3; i < d.length; i += 4) if ((d[i] ?? 0) > 0) n++;
    return n;
  });

test('handwriting in an equation note: written with the mouse, kept across an immediate reload, listed, undone', async ({
  page,
}) => {
  await open(page);
  let win = await pin(page, '4.41');
  await win.getByRole('button', { name: 'Write by hand' }).click();
  const pad = win.getByRole('img', { name: 'Handwritten note for (4.41)' });
  await expect(pad).toBeVisible();
  const box = await pad.boundingBox();
  if (!box) throw new Error('no pad');
  // The pad is a writing area: the mouse writes there without draw mode.
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 20 + i * 12, box.y + 20 + i * 3);
  await page.mouse.up();
  await expect.poll(() => inked(page, '4.41')).toBeGreaterThan(20);
  await expect(page.locator('.page-scroller__page[data-ink-strokes]')).toHaveCount(0); // not on pages

  await page.reload(); // inside the save delay: the journal has it
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Contents' }).click();
  await page.getByRole('tab', { name: 'Notes' }).click();
  const row = page.getByRole('list', { name: 'Notes' }).getByRole('button', { name: /(4.41)/ });
  await expect(row).toContainText('Handwritten note');
  await row.click();
  win = page.getByRole('dialog', { name: 'Equation (4.41)' });
  // A note with handwriting opens with it shown.
  await expect.poll(() => inked(page, '4.41')).toBeGreaterThan(20);

  await expect(win.getByRole('button', { name: 'Undo handwriting' })).toBeDisabled(); // no history yet
  // Erase it all through the eraser tool (the toolbar's eraser applies here too).
  await page.getByRole('button', { name: 'Ink', exact: true }).click();
  await page
    .getByRole('group', { name: 'Ink tools' })
    .getByRole('button', { name: 'Eraser' })
    .click();
  const b2 = await win.getByRole('img', { name: 'Handwritten note for (4.41)' }).boundingBox();
  if (!b2) throw new Error('no pad');
  await page.mouse.move(b2.x + 10, b2.y + 20);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(b2.x + 10 + i * 10, b2.y + 20 + i * 2);
  await page.mouse.up();
  await expect.poll(() => inked(page, '4.41')).toBe(0);
  await expect(win.getByRole('button', { name: 'Undo handwriting' })).toBeEnabled();
  await win.getByRole('button', { name: 'Undo handwriting' }).click();
  await expect.poll(() => inked(page, '4.41')).toBeGreaterThan(20);

  // Erased again, then reloaded at once: the erase is kept too, and the note leaves the list.
  await page.mouse.move(b2.x + 10, b2.y + 20);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(b2.x + 10 + i * 10, b2.y + 20 + i * 2);
  await page.mouse.up();
  await expect.poll(() => inked(page, '4.41')).toBe(0);
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Contents' }).click();
  await page.getByRole('tab', { name: 'Notes' }).click();
  await expect(
    page.getByRole('list', { name: 'Notes' }).getByRole('button', { name: /(4.41)/ }),
  ).toHaveCount(0);
});
