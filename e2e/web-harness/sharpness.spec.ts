import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// The Tab S6 Lite's 1.5 device px per CSS px, with a width that gives the page a fractional CSS
// width. A page canvas that isn't 1:1 with device pixels is resampled and its text looks soft.
test.use({ viewport: { width: 801, height: 1000 }, deviceScaleFactor: 1.5 });

interface CanvasFit {
  page: string;
  backing: number;
  shownDevice: number;
  offX: number;
  offY: number;
}

function fits(page: Page): Promise<CanvasFit[]> {
  return page.evaluate(() => {
    const d = (globalThis as unknown as { devicePixelRatio: number }).devicePixelRatio;
    const doc = (
      globalThis as unknown as { document: { querySelectorAll(s: string): ArrayLike<unknown> } }
    ).document;
    type C = {
      width: number;
      dataset: { page: string };
      getBoundingClientRect(): { left: number; top: number; width: number };
    };
    const frac = (v: number) => Math.abs(v - Math.round(v));
    return Array.from(
      doc.querySelectorAll('.page-scroller__sheet > canvas[data-page]') as ArrayLike<C>,
    ).map((c) => {
      const r = c.getBoundingClientRect();
      return {
        page: c.dataset.page,
        backing: c.width,
        shownDevice: r.width * d,
        offX: frac(r.left * d),
        offY: frac(r.top * d),
      };
    });
  });
}

test('page canvases map 1:1 to device pixels at DPR 1.5 (sharp text)', async ({ page }) => {
  test.setTimeout(90_000);
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const check = async () => {
    await page.waitForTimeout(800); // the full-quality pass after the idle delay
    const full = (await fits(page)).filter((f) => f.backing > 0);
    expect(full.length).toBeGreaterThan(0);
    for (const f of full) {
      expect(Math.abs(f.shownDevice - f.backing), `page ${f.page} size`).toBeLessThan(0.01);
      expect(f.offX, `page ${f.page} x offset`).toBeLessThan(0.02);
      expect(f.offY, `page ${f.page} y offset`).toBeLessThan(0.02);
    }
  };
  await check();
  // An odd CSS scroll offset is half a device pixel at DPR 1.5: slots must compensate.
  await page
    .locator('.page-scroller')
    .first()
    .evaluate((el) => {
      (el as unknown as { scrollTop: number }).scrollTop = 335;
    });
  await check();
  // A programmatic jump (the reader computes a fractional scroll position).
  await page.getByLabel('Page number').fill('7');
  await page.getByLabel('Page number').press('Enter');
  await expect.poll(() => pagePainted(page, 6)).toBe(true);
  await check();
});
