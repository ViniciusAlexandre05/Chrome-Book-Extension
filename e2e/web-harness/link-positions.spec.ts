import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { FIXTURES, PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

/** Every hotspot on page 1 as [label, x, y] in fractions of the page (left/top of its box). */
async function hotspots(page: Page) {
  const link = page.locator('.page-scroller__page[data-page="0"] a.eq-link').first();
  await expect(link).toBeAttached({ timeout: 30_000 });
  return page.evaluate(() => {
    type R = { left: number; top: number; width: number; height: number };
    type El = { getBoundingClientRect(): R; dataset: Record<string, string> };
    const doc = (
      globalThis as unknown as {
        document: { querySelector(s: string): El | null; querySelectorAll(s: string): El[] };
      }
    ).document;
    const sheet = doc.querySelector('.page-scroller__page[data-page="0"] .page-scroller__sheet');
    const s = sheet?.getBoundingClientRect();
    if (!s) return [];
    return [...doc.querySelectorAll('.page-scroller__page[data-page="0"] a.eq-link')].map((a) => {
      const r = a.getBoundingClientRect();
      return [
        a.dataset.label ?? '',
        (r.left - s.left) / s.width,
        (r.top - s.top) / s.height,
      ] as const;
    });
  });
}

/**
 * T2.2.9: in a PDF whose page box doesn't start at (0, 0) (trim/bleed boxes of publisher PDFs),
 * the hotspots must stay on the reference text. They used to shift right by the box's x offset.
 */
test('hotspots stay on the references when the page box is offset', async ({ page, browser }) => {
  await servePdf(page, 'references');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/references.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  const plain = await hotspots(page);
  expect(plain.length).toBeGreaterThan(0);

  // Same pages, boxes moved 50 pt right and 30 pt up: the content shows 50 pt further left.
  const pdf = await PDFDocument.load(readFileSync(path.join(FIXTURES, 'references.pdf')));
  let w = 0;
  let h = 0;
  for (const p of pdf.getPages()) {
    ({ width: w, height: h } = p.getSize());
    p.setMediaBox(50, 30, w, h);
  }
  // A fresh profile: pdf-lib keeps the file's ID, so the first one's saved index would be reused.
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const other = await context.newPage();
  const shiftedName = 'references-offset';
  await servePdf(other, shiftedName, await pdf.save());
  await other.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/${shiftedName}.pdf`)}`);
  await expect.poll(() => pagePainted(other, 0)).toBe(true);
  const shifted = await hotspots(other);
  await context.close();

  expect(shifted.map((l) => l[0])).toEqual(plain.map((l) => l[0]));
  shifted.forEach(([, x, y], i) => {
    const [, px = 0, py = 0] = plain[i] ?? [];
    expect(x).toBeCloseTo(px - 50 / w, 3);
    expect(y).toBeCloseTo(py + 30 / h, 3);
  });
});
