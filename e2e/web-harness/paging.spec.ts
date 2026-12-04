import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T1.7.2c: one page at a time (rows snap) and sideways page-turn (←/→, swipe).

async function choose(page: Page, label: string) {
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByRole('dialog', { name: 'Appearance' }).getByLabel(label, { exact: true }).check();
  await page.keyboard.press('Escape');
}

/** The page whose top is at the top of the view (within a few px), or -1. */
const pageAtTop = (page: Page) =>
  page
    .locator('.page-scroller')
    .first()
    .evaluate((el) => {
      const top = el.getBoundingClientRect().top;
      for (const p of el.querySelectorAll('.page-scroller__page')) {
        if (Math.abs(p.getBoundingClientRect().top - top) < 30)
          return Number((p as unknown as { dataset: { page?: string } }).dataset.page);
      }
      return -1;
    });

test('paging: one page at a time, then turning pages sideways', async ({ page }) => {
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);

  await choose(page, 'One page at a time');
  await expect(page.locator('.page-scroller').first()).toHaveAttribute('data-paging', 'single');
  await page.locator('.page-scroller').first().focus();
  await page.keyboard.press('PageDown');
  await expect.poll(() => pageAtTop(page)).toBe(1);
  await page.keyboard.press('PageDown');
  await expect.poll(() => pageAtTop(page)).toBe(2);

  await choose(page, 'Turn pages sideways');
  await expect(page.locator('.page-scroller').first()).toHaveAttribute('data-paging', 'horizontal');
  await page.locator('.page-scroller').first().focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => pageAtTop(page)).toBe(3);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => pageAtTop(page)).toBe(2);

  // A sideways finger swipe turns the page (synthetic touch pointer events).
  await page
    .locator('.page-scroller')
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      const y = r.top + r.height / 2;
      // e2e has no DOM types: the page's PointerEvent through a cast.
      type Init = {
        pointerId: number;
        pointerType: string;
        clientX: number;
        clientY: number;
        bubbles: boolean;
      };
      const PE = (globalThis as unknown as { PointerEvent: new (t: string, i: Init) => Event })
        .PointerEvent;
      const at = (type: string, x: number) =>
        el.dispatchEvent(
          new PE(type, {
            pointerId: 7,
            pointerType: 'touch',
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
      at('pointerdown', r.left + r.width * 0.7);
      at('pointerup', r.left + r.width * 0.2);
    });
  await expect.poll(() => pageAtTop(page)).toBe(3);

  // Back to continuous: no snapping.
  await choose(page, 'Continuous scroll');
  await expect(page.locator('.page-scroller').first()).not.toHaveAttribute('data-paging');
});
