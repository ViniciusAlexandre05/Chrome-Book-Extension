import { test, expect } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// A Tab S6 Lite in portrait: touch screen, coarse pointer, 1.5 device pixels per CSS px.
test.use({
  viewport: { width: 800, height: 1261 },
  deviceScaleFactor: 1.5,
  hasTouch: true,
  isMobile: true,
});

test('tablet: tapping a reference opens a bottom sheet (no hover preview); Pin floats it', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  // Chapter 2 pages refer back to Eq. (1.1) on p. 1.
  await page.getByLabel('Page number').fill('41');
  await page.getByLabel('Page number').press('Enter');
  await expect.poll(() => pagePainted(page, 40)).toBe(true);
  const link = page
    .locator('.page-scroller__page[data-page="40"] a.eq-link[data-label="1.1"]')
    .first();
  await expect(link).toBeAttached({ timeout: 60_000 });
  await link.scrollIntoViewIfNeeded();
  await link.tap();

  const sheet = page.locator('.eq-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('(1.1) · p. 1');
  // The tap must not also open the hover preview or a floating window.
  await page.waitForTimeout(600); // longer than the hover delay
  await expect(page.locator('.eq-popup')).toHaveCount(0);
  await expect(page.locator('.eq-window')).toHaveCount(0);
  // The reader stays where it was.
  await expect(page.getByLabel('Page number')).toHaveValue('41');

  // Finger-sized buttons.
  const close = sheet.getByRole('button', { name: 'Close equation (1.1)' });
  const box = await close.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);

  // Swipe up expands, Esc closes.
  const bar = sheet.locator('.eq-sheet__bar');
  const b = await bar.boundingBox();
  if (!b) throw new Error('no bar');
  await page.mouse.move(b.x + 40, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 40, b.y - 120, { steps: 6 });
  await page.mouse.up();
  await expect(sheet).toHaveAttribute('data-expanded', '');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  // Pin turns it into a floating window.
  await link.tap();
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Pin' }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Equation (1.1)' })).toBeVisible();
});

test('tablet: swiping the sheet down closes it', async ({ page }) => {
  test.setTimeout(120_000);
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByLabel('Page number').fill('41');
  await page.getByLabel('Page number').press('Enter');
  await expect.poll(() => pagePainted(page, 40)).toBe(true);
  const link = page
    .locator('.page-scroller__page[data-page="40"] a.eq-link[data-label="1.1"]')
    .first();
  await expect(link).toBeAttached({ timeout: 60_000 });
  await link.scrollIntoViewIfNeeded();
  await link.tap();
  const sheet = page.locator('.eq-sheet');
  await expect(sheet).toBeVisible();
  const b = await sheet.locator('.eq-sheet__bar').boundingBox();
  if (!b) throw new Error('no bar');
  await page.mouse.move(b.x + 40, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 40, b.y + 200, { steps: 6 });
  await page.mouse.up();
  await expect(sheet).toHaveCount(0);
});

test('tablet toolbar: one row, no zoom buttons, marker bar with ↩ Return at the bottom', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const title = page.locator('.book-view__bar h1');
  const titleBox = await title.boundingBox();
  expect(titleBox?.height ?? 99).toBeLessThan(40); // one line, not wrapped
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Zoom out' })).toBeHidden();
  await expect(page.getByLabel('Zoom level')).toBeVisible();

  const bar = await page.getByRole('navigation', { name: 'Markers' }).boundingBox();
  const pages = await page.locator('.book-view__body').boundingBox();
  if (!bar || !pages) throw new Error('layout missing');
  expect(bar.y).toBeGreaterThanOrEqual(pages.y + pages.height - 1); // below the pages
  expect(bar.y + bar.height).toBeGreaterThan(1261 - 2); // at the bottom edge
  const ret = await page.getByRole('button', { name: /Return/ }).boundingBox();
  expect(ret?.height ?? 0).toBeGreaterThanOrEqual(44);
  for (const name of ['Library', 'Contents', 'Appearance']) {
    const b = await page.getByRole('button', { name, exact: true }).boundingBox();
    expect(b?.height ?? 0).toBeGreaterThanOrEqual(40);
  }
});

test('tablet: pinch scales the pages live (CSS only), then lays out once; the pinch point stays', async ({
  page,
}) => {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const cdp = await page.context().newCDPSession(page);
  const zoom = page.getByLabel('Zoom level');
  const before = await zoom.inputValue();
  const scroller = page.getByLabel('Pages', { exact: true });
  const box = (await scroller.boundingBox()) ?? { x: 0, y: 0, width: 800, height: 1000 };
  const cx = box.x + box.width / 2;
  const cy = box.y + 300;
  // The page point under the fingers, in page fractions, before the pinch.
  const pointUnder = () =>
    page.evaluate(
      ({ x, y }) => {
        const doc = (
          globalThis as unknown as {
            document: {
              querySelector(s: string): {
                getBoundingClientRect(): {
                  left: number;
                  top: number;
                  width: number;
                  height: number;
                };
              } | null;
            };
          }
        ).document;
        const c = doc.querySelector('.page-scroller__sheet > canvas[data-page="0"]');
        const r = c?.getBoundingClientRect();
        return r ? { fx: (x - r.left) / r.width, fy: (y - r.top) / r.height } : null;
      },
      { x: cx, y: cy },
    );
  const at = await pointUnder();
  const pts = (d: number) => [
    { x: cx - d, y: cy, id: 1 },
    { x: cx + d, y: cy, id: 2 },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(60) });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(60 + i * 6) });
  }
  // Mid-gesture: a CSS scale on the content, no relayout yet. Fingers 60 → 120 px apart: 2×.
  const liveScale = async () => {
    const t = await page
      .locator('.page-scroller__content')
      .first()
      .evaluate((el) => (el as unknown as { style: { transform: string } }).style.transform);
    return Number(/^scale\(([\d.]+)\)$/.exec(t)?.[1] ?? 0);
  };
  await expect.poll(liveScale).toBeCloseTo(2, 1);
  await expect(zoom).toHaveValue(before);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  // Released: laid out at the new zoom, transform gone, the pinch point still under the fingers.
  await expect(zoom).toHaveValue('custom');
  await expect
    .poll(() =>
      page
        .locator('.page-scroller__content')
        .first()
        .evaluate((el) => (el as unknown as { style: { transform: string } }).style.transform),
    )
    .toBe('');
  const after = await pointUnder();
  expect(Math.abs((after?.fx ?? 0) - (at?.fx ?? 1))).toBeLessThan(0.02);
  expect(Math.abs((after?.fy ?? 0) - (at?.fy ?? 1))).toBeLessThan(0.02);
});
