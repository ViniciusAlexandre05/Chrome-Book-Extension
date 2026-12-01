import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

const open = async (page: Page) => {
  await servePdf(page, 'references');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/references.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.locator('a.eq-link').first()).toBeAttached({ timeout: 30_000 });
};

/** Opacity of the first link's hint layer (its ::after). */
const hint = (page: Page) =>
  page
    .locator('a.eq-link')
    .first()
    .evaluate((el) => {
      const g = globalThis as unknown as {
        getComputedStyle(e: unknown, pseudo: string): { opacity: string };
      };
      return Number(g.getComputedStyle(el, '::after').opacity);
    });

const scrollABit = (page: Page) =>
  page.getByLabel('Pages', { exact: true }).evaluate((el) => {
    (el as unknown as { scrollTop: number }).scrollTop += 40;
  });

const choose = async (page: Page, label: string) => {
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page
    .getByRole('dialog', { name: 'Appearance' })
    .getByRole('group', { name: 'Show equation links' })
    .getByRole('radio', { name: label })
    .check();
  await page.keyboard.press('Escape');
};

test('links glow briefly when the pages come to rest (default), never while moving', async ({
  page,
}) => {
  await open(page);
  await expect.poll(() => hint(page), { timeout: 4000 }).toBe(0); // the hint after opening ended
  await scrollABit(page);
  // Moving: no hint (the scroll event lands within a frame).
  await expect(page.getByLabel('Pages', { exact: true })).not.toHaveAttribute('data-settled', '');
  await expect.poll(() => hint(page)).toBe(1); // at rest: the hint
  await expect.poll(() => hint(page), { timeout: 4000 }).toBe(0); // then it fades away
});

test('"Always" underlines links all the time; "Off" never hints; the choice persists', async ({
  page,
}) => {
  await open(page);
  await choose(page, 'Always (underline)');
  await expect.poll(() => hint(page)).toBe(1);
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-link-hint', 'always');

  await choose(page, 'Off');
  await scrollABit(page);
  await page.waitForTimeout(600); // past the rest point
  expect(await hint(page)).toBe(0);
});
