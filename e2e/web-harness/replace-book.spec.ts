import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

/** Drops a fixture PDF onto the window, like a file dragged in (or Android "Open with"). */
async function dropPdf(page: Page, name: string) {
  // A script string: e2e code has no DOM types (it runs in the page).
  await page.evaluate(`(async () => {
    const bytes = await (await fetch(${JSON.stringify(`${PDF_ORIGIN}/${name}.pdf`)})).arrayBuffer();
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], ${JSON.stringify(`${name}.pdf`)}, { type: 'application/pdf' }));
    for (const type of ['dragover', 'drop']) {
      window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }
  })()`);
}

test('opening another book over an open one keeps the first book’s place', async ({ page }) => {
  test.setTimeout(120_000);
  await servePdf(page, 'long-book');
  await servePdf(page, 'references');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByLabel('Page number').fill('121');
  await page.getByLabel('Page number').press('Enter');
  await expect.poll(() => pagePainted(page, 120)).toBe(true);

  await dropPdf(page, 'references');
  await expect(page.getByLabel('Page number')).toHaveValue('1');
  await expect(page.locator('.book-title, h1').first()).toContainText('references');

  await page.getByRole('button', { name: 'Library' }).click();
  await expect(page.getByText(/p\. 121 of 1000/)).toBeVisible();
});

test('jump, then Library at once: the Library shows the new place', async ({ page }) => {
  test.setTimeout(120_000);
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByLabel('Page number').fill('321');
  await page.getByLabel('Page number').press('Enter');
  // No wait for the debounced save: the view is torn down right after the jump.
  await page.getByRole('button', { name: 'Library' }).click();
  await expect(page.getByText(/p\. 321 of 1000/)).toBeVisible();
});
