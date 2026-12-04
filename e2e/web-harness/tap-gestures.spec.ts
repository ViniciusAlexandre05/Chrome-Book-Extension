import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T2.2.11: two-finger tap = undo ink, three-finger tap = Return (the input.gestures settings).

/** A quick tap of `fingers` touch points on the pages (synthetic pointer events). */
async function tap(page: Page, fingers: number) {
  await page
    .locator('.page-scroller')
    .first()
    .evaluate((el, n) => {
      type Init = {
        pointerId: number;
        pointerType: string;
        clientX: number;
        clientY: number;
        bubbles: boolean;
      };
      const PE = (globalThis as unknown as { PointerEvent: new (t: string, i: Init) => Event })
        .PointerEvent;
      const r = el.getBoundingClientRect();
      const at = (type: string, i: number) =>
        el.dispatchEvent(
          new PE(type, {
            pointerId: 50 + i,
            pointerType: 'touch',
            clientX: r.left + 200 + i * 80,
            clientY: r.top + 300,
            bubbles: true,
          }),
        );
      for (let i = 0; i < n; i++) at('pointerdown', i);
      for (let i = 0; i < n; i++) at('pointerup', i);
    }, fingers);
}

const strokes = (page: Page) =>
  page.locator('.page-scroller__page[data-page="0"]').getAttribute('data-ink-strokes');

test('tap gestures: two fingers undo ink, three fingers return; settable', async ({ page }) => {
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);

  // A stroke, then a two-finger tap undoes it.
  await page.getByRole('button', { name: 'Ink', exact: true }).click();
  await page.getByRole('button', { name: 'Draw with the mouse' }).click();
  const b = await page.locator('.page-scroller__page[data-page="0"]').boundingBox();
  if (!b) throw new Error('no page');
  await page.mouse.move(b.x + 150, b.y + 250);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + 150 + i * 10, b.y + 250 + i * 3);
  await page.mouse.up();
  await expect.poll(() => strokes(page)).toBe('1');
  await page.getByRole('button', { name: 'Draw with the mouse' }).click();
  await tap(page, 2);
  await expect.poll(() => strokes(page)).toBe(null);

  // Jump to page 4, then a three-finger tap returns.
  await page.locator('.page-scroller').first().focus();
  await page.keyboard.press('g');
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Page number')).toHaveValue('4');
  await tap(page, 3);
  await expect(page.getByLabel('Page number')).toHaveValue('1');

  // Turned off in the settings: a two-finger tap does nothing.
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'All settings…' }).click();
  const panel = page.getByRole('dialog', { name: 'Settings' });
  await panel.locator('[data-setting="input.gestures.twoFingerTap"] select').selectOption('none');
  await panel.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Draw with the mouse' }).click();
  await page.mouse.move(b.x + 150, b.y + 250);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + 150 + i * 10, b.y + 250 + i * 3);
  await page.mouse.up();
  await expect.poll(() => strokes(page)).toBe('1');
  await tap(page, 2);
  await page.waitForTimeout(300);
  expect(await strokes(page)).toBe('1');
});
