import { test, expect, type CDPSession, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

const open = async (page: Page) => {
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
};

const firstPage = (page: Page) => page.locator('.page-scroller__page[data-page="0"]').first();
const strokes = async (page: Page) =>
  Number((await firstPage(page).getAttribute('data-ink-strokes')) ?? 0);

/** A point inside page 1, away from links: fractions of the page box. */
async function at(page: Page, fx: number, fy: number) {
  const box = await firstPage(page).boundingBox();
  if (!box) throw new Error('page 1 not laid out');
  return { x: box.x + box.width * fx, y: box.y + Math.min(box.height, 700) * fy };
}

async function mouseStroke(page: Page) {
  const a = await at(page, 0.3, 0.3);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + i * 12, a.y + i * 4);
  await page.mouse.up();
}

/** A pen stroke through CDP (pointerType pen); `button` 'right' = the barrel button held. */
async function penStroke(cdp: CDPSession, page: Page, button: 'left' | 'right' = 'left') {
  const a = await at(page, 0.3, 0.3);
  const buttons = button === 'left' ? 1 : 2;
  const send = (type: string, x: number, y: number, extra = {}) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      pointerType: 'pen',
      button,
      buttons,
      clickCount: 1,
      force: 0.6,
      ...extra,
    });
  await send('mousePressed', a.x, a.y);
  for (let i = 1; i <= 8; i++) await send('mouseMoved', a.x + i * 12, a.y + i * 4);
  await send('mouseReleased', a.x + 96, a.y + 32, { buttons: 0 });
}

test('mouse: writes only in draw mode (D); Esc leaves it; Ctrl+Z / Ctrl+Y undo and redo', async ({
  page,
}) => {
  await open(page);
  await mouseStroke(page);
  expect(await strokes(page)).toBe(0); // a plain mouse drag isn't ink

  await page.keyboard.press('d');
  await expect(page.getByLabel('Pages', { exact: true })).toHaveAttribute('data-ink', 'draw');
  await mouseStroke(page);
  await expect.poll(() => strokes(page)).toBe(1);

  await page.keyboard.press('Control+z');
  await expect.poll(() => strokes(page)).toBe(0);
  await page.keyboard.press('Control+y');
  await expect.poll(() => strokes(page)).toBe(1);

  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Pages', { exact: true })).not.toHaveAttribute('data-ink', /.+/);
  await mouseStroke(page);
  expect(await strokes(page)).toBe(1);
});

test('pen: writes without draw mode; the barrel button erases', async ({ page }) => {
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  await penStroke(cdp, page);
  await expect.poll(() => strokes(page)).toBe(1);
  await penStroke(cdp, page);
  await expect.poll(() => strokes(page)).toBe(2);
  // Barrel held: the same path erases both.
  await penStroke(cdp, page, 'right');
  await expect.poll(() => strokes(page)).toBe(0);
  // One undo step brings back everything that drag erased.
  await page.keyboard.press('Control+z');
  await expect.poll(() => strokes(page)).toBe(2);
});

test('touch never writes, even in draw mode', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true });
  const page = await context.newPage();
  await open(page);
  await page.keyboard.press('d');
  const cdp = await page.context().newCDPSession(page);
  const a = await at(page, 0.3, 0.3);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: a.x, y: a.y, id: 1 }],
  });
  for (let i = 1; i <= 6; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: a.x + i * 5, y: a.y - i * 20, id: 1 }],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(200);
  expect(await strokes(page)).toBe(0);
  await context.close();
});
