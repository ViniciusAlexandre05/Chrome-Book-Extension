import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T2.8.5–T2.8.6 (user request 2026-12-01): copy text by dragging over it, and snip a part of a
// page to copy, share or save as a picture (for an AI agent).

const PAGE_WIDTH = 504; // right-labels: 504 × 720 pt
// Equation (4.41) on page 1: its box and label, in page points.
const EQ = { x0: 215, x1: 436, y: 192, top: 180, bottom: 204 };

/** A page point on screen (no crop: the page box is the whole page). */
async function onPage(page: Page, x: number, y: number) {
  const box = await page.locator('.page-scroller__page[data-page="0"]').boundingBox();
  if (!box) throw new Error('page 1 not laid out');
  const k = box.width / PAGE_WIDTH;
  return { x: box.x + x * k, y: box.y + y * k };
}

/** The browser's clipboard, typed here (the e2e project has no DOM types). */
type Clip = {
  readText(): Promise<string>;
  read(): Promise<{ types: readonly string[] }[]>;
};

async function drag(page: Page, a: { x: number; y: number }, b: { x: number; y: number }) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    delete (globalThis as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Ink', exact: true }).click();
});

test('copy text: drag over a line, its words are on the clipboard', async ({ page }) => {
  await page
    .getByRole('group', { name: 'Ink tools' })
    .getByRole('button', { name: 'Copy text' })
    .click();
  await drag(page, await onPage(page, EQ.x0, EQ.y), await onPage(page, EQ.x1, EQ.y));
  await expect(page.locator('.status-layer__msg')).toContainText('Copied');
  const text = await page.evaluate(() =>
    (globalThis as unknown as { navigator: { clipboard: Clip } }).navigator.clipboard.readText(),
  );
  expect(text).toContain('(4.41)');
  // Nothing is drawn: the page has no ink afterwards.
  await expect(page.getByRole('button', { name: 'Undo ink' })).toBeDisabled();
});

test('snip: drag a box, then copy and save it as a sharp PNG', async ({ page }) => {
  await page
    .getByRole('group', { name: 'Ink tools' })
    .getByRole('button', { name: 'Snip' })
    .click();
  await drag(page, await onPage(page, EQ.x0, EQ.top), await onPage(page, EQ.x1, EQ.bottom));
  const panel = page.getByRole('dialog', { name: 'Snip of page 1' });
  const img = panel.getByRole('img', { name: 'Snip of page 1' });
  await expect(img).toBeVisible();
  // Rendered at 4 px per point: sharp text for an agent, whatever the zoom on screen.
  const natural = await img.evaluate(
    (el) => (el as unknown as { naturalWidth: number }).naturalWidth,
  );
  expect(natural).toBeGreaterThan((EQ.x1 - EQ.x0) * 3.9);

  await panel.getByRole('button', { name: 'Copy image' }).click();
  await expect(page.locator('.status-layer__msg')).toContainText('Snip copied.');
  await expect(panel).toBeHidden();
  const types = await page.evaluate(async () => {
    const clip = (globalThis as unknown as { navigator: { clipboard: Clip } }).navigator.clipboard;
    return (await clip.read()).flatMap((item) => [...item.types]);
  });
  expect(types).toContain('image/png');

  // Again, and save it.
  await drag(page, await onPage(page, EQ.x0, EQ.top), await onPage(page, EQ.x1, EQ.bottom));
  await expect(img).toBeVisible();
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Save image' }).click();
  expect((await download).suggestedFilename()).toBe('right-labels p1 snip.png');

  // A tap is no snip; Esc closes a snip.
  const p = await onPage(page, 100, 100);
  await page.mouse.click(p.x, p.y);
  await expect(panel).toHaveCount(0);
  await drag(page, await onPage(page, EQ.x0, EQ.top), await onPage(page, EQ.x1, EQ.bottom));
  await expect(img).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});
