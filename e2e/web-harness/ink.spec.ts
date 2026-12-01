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

/** A point inside page 1 (fractions of its box; 0.3, 0.15 is blank paper above the heading). */
async function at(page: Page, fx: number, fy: number) {
  const box = await firstPage(page).boundingBox();
  if (!box) throw new Error('page 1 not laid out');
  return { x: box.x + box.width * fx, y: box.y + Math.min(box.height, 700) * fy };
}

async function mouseStroke(page: Page) {
  const a = await at(page, 0.3, 0.15);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + i * 12, a.y + i * 4);
  await page.mouse.up();
}

/** A pen stroke through CDP (pointerType pen); `button` 'right' = the barrel button held. */
async function penStroke(cdp: CDPSession, page: Page, button: 'left' | 'right' = 'left') {
  const a = await at(page, 0.3, 0.15);
  const buttons = button === 'left' ? 1 : 2;
  const send = (
    type: 'mousePressed' | 'mouseMoved' | 'mouseReleased',
    x: number,
    y: number,
    extra = {},
  ) =>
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
  const a = await at(page, 0.3, 0.15);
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

/** Darkest and lightest luma in a 7×7 device-pixel patch of page 1's canvas around a point. */
async function patch(page: Page, x: number, y: number) {
  return page.evaluate(
    ({ x, y }) => {
      type Ctx = {
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      };
      type Canvas = {
        width: number;
        getBoundingClientRect(): { left: number; top: number; width: number };
        getContext(t: '2d'): Ctx | null;
      };
      const doc = (
        globalThis as unknown as { document: { querySelector(s: string): Canvas | null } }
      ).document;
      const c = doc.querySelector('.page-scroller__sheet > canvas[data-page="0"]');
      const ctx = c?.getContext('2d');
      if (!c || !ctx) return { min: -1, max: -1 };
      const r = c.getBoundingClientRect();
      const k = c.width / r.width;
      const px = Math.round((x - r.left) * k) - 3;
      const py = Math.round((y - r.top) * k) - 3;
      const d = ctx.getImageData(px, py, 7, 7).data;
      let min = 255;
      let max = 0;
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0);
        min = Math.min(min, l);
        max = Math.max(max, l);
      }
      return { min, max };
    },
    { x, y },
  );
}

/** The middle of the strokes the helpers above draw. */
const mid = async (page: Page) => {
  const a = await at(page, 0.3, 0.15);
  return { x: a.x + 48, y: a.y + 16 };
};

test('ink is drawn on the page in the theme ink color; erasing restores the page', async ({
  page,
}) => {
  await open(page);
  const m = await mid(page);
  const before = await patch(page, m.x, m.y);
  expect(before.min).toBeGreaterThan(150); // blank paper there

  await page.keyboard.press('d');
  await mouseStroke(page);
  await expect.poll(async () => (await patch(page, m.x, m.y)).min).toBeLessThan(80);
  // The wet layer is put away once the stroke is on the page.
  await expect(page.locator('.page-scroller__wet')).toBeHidden();

  // Night: the same stroke turns light on the dark page (palette slot, not a stored color).
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page
    .getByRole('dialog', { name: 'Appearance' })
    .getByRole('radio', { name: 'Night' })
    .check();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await patch(page, m.x, m.y)).max).toBeGreaterThan(150);

  // Erase (pen barrel) brings the plain page back.
  const cdp = await page.context().newCDPSession(page);
  await penStroke(cdp, page, 'right');
  await expect.poll(() => strokes(page)).toBe(0);
  await expect.poll(async () => (await patch(page, m.x, m.y)).max).toBeLessThan(90);
});

test('ink survives an immediate reload (journaled, then saved)', async ({ page }) => {
  await open(page);
  await page.keyboard.press('d');
  await mouseStroke(page);
  await expect.poll(() => strokes(page)).toBe(1);
  await page.reload(); // well inside the 1 s save delay
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect.poll(() => strokes(page)).toBe(1);
  const m = await mid(page);
  await expect.poll(async () => (await patch(page, m.x, m.y)).min).toBeLessThan(80);
  // Erasing is saved the same way.
  const cdp = await page.context().newCDPSession(page);
  await penStroke(cdp, page, 'right');
  await expect.poll(() => strokes(page)).toBe(0);
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.waitForTimeout(300);
  expect(await strokes(page)).toBe(0);
});

test('ink of a page scrolled far away is unloaded, and back when the page returns', async ({
  page,
}) => {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.keyboard.press('d');
  await mouseStroke(page);
  await expect.poll(() => strokes(page)).toBe(1);
  const go = async (n: number) => {
    await page.getByLabel('Page number').fill(String(n));
    await page.getByLabel('Page number').press('Enter');
    await expect.poll(() => pagePainted(page, n - 1)).toBe(true);
  };
  await go(300);
  await expect(firstPage(page)).toHaveCount(0); // its slot (and ink) are gone
  await go(1);
  await expect.poll(() => strokes(page)).toBe(1);
});

/**
 * Luma stats along one horizontal band of page 1's canvas (client y, between client x0 and x1):
 * the darkest pixel (text), and the mean of the paper pixels (luma > 150).
 */
async function band(page: Page, y: number, x0: number, x1: number) {
  return page.evaluate(
    ({ y, x0, x1 }) => {
      type Ctx = {
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      };
      type Canvas = {
        width: number;
        getBoundingClientRect(): { left: number; top: number; width: number };
        getContext(t: '2d'): Ctx | null;
      };
      const doc = (
        globalThis as unknown as { document: { querySelector(s: string): Canvas | null } }
      ).document;
      const c = doc.querySelector('.page-scroller__sheet > canvas[data-page="0"]');
      const ctx = c?.getContext('2d');
      if (!c || !ctx) return { min: -1, paper: -1 };
      const r = c.getBoundingClientRect();
      const k = c.width / r.width;
      const px = Math.round((x0 - r.left) * k);
      const d = ctx.getImageData(px, Math.round((y - r.top) * k) - 1, Math.round((x1 - x0) * k), 3)
        .data;
      let min = 255;
      let sum = 0;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0);
        min = Math.min(min, l);
        if (l > 150) {
          sum += l;
          n++;
        }
      }
      return { min, paper: n ? sum / n : -1 };
    },
    { y, x0, x1 },
  );
}

test('toolbar: the highlighter goes behind the text; colors, widths, undo and redo', async ({
  page,
}) => {
  await open(page);
  const bar = page.getByRole('group', { name: 'Ink tools' });
  await expect(bar).toBeHidden();
  await page.getByRole('button', { name: 'Ink', exact: true }).click();
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Undo ink' })).toBeDisabled();

  // A text line on page 1: the first band (from the top) with dark pixels.
  const box = await firstPage(page).boundingBox();
  if (!box) throw new Error('page 1 not laid out');
  const x0 = box.x + box.width * 0.1;
  const x1 = box.x + box.width * 0.9;
  let y = -1;
  for (let f = 0.1; f < 0.6 && y < 0; f += 0.01) {
    const yy = box.y + Math.min(box.height, 700) * f;
    if ((await band(page, yy, x0, x1)).min < 80) y = yy;
  }
  expect(y).toBeGreaterThan(0);
  const before = await band(page, y, x0, x1);

  await bar.getByRole('button', { name: 'Highlighter', exact: true }).click();
  await bar.getByRole('button', { name: 'Highlighter Color 2' }).click();
  await bar.getByRole('button', { name: 'Thick' }).click();
  await expect(bar.getByRole('button', { name: 'Draw with the mouse' })).toHaveAttribute(
    'aria-pressed',
    'true',
  ); // choosing a tool turns drawing on
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 16; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / 16, y);
  await page.mouse.up();
  await expect.poll(() => strokes(page)).toBe(1);
  const after = await band(page, y, x0, x1);
  expect(after.paper).toBeLessThan(before.paper - 10); // the paper is tinted…
  expect(after.min).toBeLessThan(80); // …and the text still reads dark through it (multiply)

  await expect(bar.getByRole('button', { name: 'Undo ink' })).toBeEnabled();
  await bar.getByRole('button', { name: 'Undo ink' }).click();
  await expect.poll(() => strokes(page)).toBe(0);
  await expect(bar.getByRole('button', { name: 'Undo ink' })).toBeDisabled();
  await bar.getByRole('button', { name: 'Redo ink' }).click();
  await expect.poll(() => strokes(page)).toBe(1);
});

test('the toolbar, its tool, color and width are remembered after a reload', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Ink', exact: true }).click();
  const bar = page.getByRole('group', { name: 'Ink tools' });
  await bar.getByRole('button', { name: 'Pen', exact: true }).click();
  await bar.getByRole('button', { name: 'Pen Color 3' }).click();
  await bar.getByRole('button', { name: 'Thick' }).click();
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(bar.getByRole('button', { name: 'Pen Color 3' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(bar.getByRole('button', { name: 'Thick' })).toHaveAttribute('aria-pressed', 'true');
  // Drawing is off after a reload (the mouse scrolls until asked); closing the bar keeps it off.
  await expect(bar.getByRole('button', { name: 'Draw with the mouse' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.getByRole('button', { name: 'Ink', exact: true }).click();
  await expect(bar).toBeHidden();
});

test('a hovering pen shows where it will write; the side button shows the eraser', async ({
  page,
}) => {
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  const a = await at(page, 0.3, 0.15);
  const hover = (x: number, y: number, buttons: number, pointerType: 'pen' | 'mouse' = 'pen') =>
    cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
      pointerType,
      button: 'none',
      buttons,
    });
  const cursor = page.locator('.ink-hover');
  await hover(a.x, a.y, 0);
  await expect(cursor).toHaveAttribute('data-kind', 'pen');
  const box = await cursor.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    expect(Math.abs(box.x + box.width / 2 - a.x)).toBeLessThan(2); // centered on the pen tip
    expect(Math.abs(box.y + box.height / 2 - a.y)).toBeLessThan(2);
  }
  await hover(a.x + 10, a.y, 2); // side button held: the eraser's reach
  await expect(cursor).toHaveAttribute('data-kind', 'erase');
  const ring = await cursor.boundingBox();
  expect(ring?.width ?? 0).toBeGreaterThan(box?.width ?? 0);
  await hover(a.x + 20, a.y, 0, 'mouse'); // a mouse has its own cursor
  await expect(cursor).not.toHaveAttribute('data-kind');
  await hover(a.x, a.y, 0);
  await expect(cursor).toHaveAttribute('data-kind', 'pen');
  await penStroke(cdp, page); // writing hides it
  await expect(cursor).not.toHaveAttribute('data-kind');
  await expect.poll(() => strokes(page)).toBe(1);
});
