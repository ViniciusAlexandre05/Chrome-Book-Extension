import { test, expect } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T1.7.4: one registry for every shortcut; `?` lists them; remap, turn off, reset; conflicts.

test('shortcuts: ? lists them; remap Go to page, see a conflict, reset; kept after reload', async ({
  page,
}) => {
  await servePdf(page, 'right-labels');
  const url = `/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`;
  await page.goto(url);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);

  await page.keyboard.press('Shift+?');
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(help).toBeVisible();
  const row = (id: string) => help.locator(`[data-shortcut="${id}"]`);
  await expect(row('go-to-page').locator('kbd')).toHaveText(['G']);
  await expect(row('equation-palette').locator('kbd')).toHaveText(['Ctrl+E']);
  // While the list is open, the book's keys stay quiet.
  await page.keyboard.press('g');
  await expect(page.getByLabel('Page number')).not.toBeFocused();

  // Change Go to page to J.
  await help.getByRole('button', { name: 'Change: Go to page' }).click();
  await expect(row('go-to-page')).toContainText('Press the new keys');
  await page.keyboard.press('Shift'); // a modifier alone waits for the key
  await page.keyboard.press('j');
  await expect(row('go-to-page').locator('kbd')).toHaveText(['J']);
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
  await page.keyboard.press('j');
  await expect(page.getByLabel('Page number')).toBeFocused();
  await page.keyboard.press('Escape');
  await page
    .locator('.page-scroller')
    .first()
    .click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('g');
  await expect(page.getByLabel('Page number')).not.toBeFocused();

  // Kept after a reload.
  await page.goto(url);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.keyboard.press('Shift+?');
  await expect(row('go-to-page').locator('kbd')).toHaveText(['J']);

  // Ctrl+E for it too: both show the conflict.
  await help.getByRole('button', { name: 'Change: Go to page' }).click();
  await page.keyboard.press('Control+e');
  await expect(row('go-to-page').getByRole('note')).toHaveText('Same keys as Go to an equation');
  await expect(row('equation-palette').getByRole('note')).toHaveText('Same keys as Go to page');

  // Esc while changing cancels the change, not the list.
  await help.getByRole('button', { name: 'Change: Go to an equation' }).click();
  await page.keyboard.press('Escape');
  await expect(help).toBeVisible();
  await expect(row('equation-palette').locator('kbd')).toHaveText(['Ctrl+E']);

  // Off, then Reset brings back G; fixed ones can't be changed.
  await help.getByRole('button', { name: 'Turn off: Go to page' }).click();
  await expect(row('go-to-page')).toContainText('Off');
  await help.getByRole('button', { name: 'Reset: Go to page' }).click();
  await expect(row('go-to-page').locator('kbd')).toHaveText(['G']);
  await expect(row('go-to-page').getByRole('note')).toHaveCount(0);
  await expect(row('marker-jump').getByRole('button')).toHaveCount(0);
  await help.getByRole('button', { name: 'Close' }).click();
  await expect(help).toHaveCount(0);
});
