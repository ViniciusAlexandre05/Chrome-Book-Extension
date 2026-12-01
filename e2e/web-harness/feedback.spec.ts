import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T2.8.1: status messages sit in the middle of the screen, over everything, in the theme's text
// color or its danger color, and never push the start screen around.

const THEMES = ['paper', 'sepia', 'dusk', 'night'] as const;

const message = (page: Page) => page.locator('.status-layer__msg');

/** "#a8372f" → "rgb(168, 55, 47)", as getComputedStyle reports colors. */
function rgb(hex: string): string {
  const n = Number.parseInt(hex.trim().slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

async function cssVar(page: Page, name: string): Promise<string> {
  return page.evaluate(
    (n) =>
      (
        globalThis as unknown as {
          getComputedStyle(e: unknown): { getPropertyValue(p: string): string };
          document: { documentElement: unknown };
        }
      )
        .getComputedStyle(
          (globalThis as unknown as { document: { documentElement: unknown } }).document
            .documentElement,
        )
        .getPropertyValue(n),
    name,
  );
}

for (const theme of THEMES) {
  test(`a failing URL shows a centered error in ${theme}, without moving the start screen`, async ({
    page,
  }) => {
    await page.goto(`/?theme=${theme}`);
    const openButton = page.getByRole('button', { name: 'Open file…' });
    const quiet = await openButton.boundingBox();

    await page.route(`${PDF_ORIGIN}/**`, (route) => route.abort());
    await page.goto(`/?theme=${theme}&file=${encodeURIComponent(`${PDF_ORIGIN}/gone.pdf`)}`);
    await expect(message(page)).toHaveText(/Couldn't open that file/);
    await expect(message(page)).toHaveAttribute('data-tone', 'error');
    await expect(message(page)).toHaveCSS('color', rgb(await cssVar(page, '--color-danger')));

    // Centered horizontally, near the middle vertically (the busy ring's slot sits below it).
    const box = await message(page).boundingBox();
    const view = page.viewportSize();
    expect(box && view).toBeTruthy();
    if (box && view) {
      expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(2);
      expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThan(40);
    }
    expect(await openButton.boundingBox()).toEqual(quiet);

    // Errors stay until tapped.
    await page.waitForTimeout(500);
    await expect(message(page)).toHaveAttribute('data-shown', 'true');
    await message(page).click();
    await expect(message(page)).toHaveAttribute('data-shown', 'false');
    await expect(message(page)).toHaveCSS('opacity', '0');
  });
}

test('opening a book shows no "Opening…" text', async ({ page }) => {
  await page.addInitScript(() => {
    const g = globalThis as unknown as {
      seen: string[];
      MutationObserver: new (cb: () => void) => { observe(n: unknown, o: unknown): void };
      document: { documentElement: { textContent: string | null } };
    };
    g.seen = [];
    new g.MutationObserver(() => {
      const text = g.document.documentElement.textContent ?? '';
      if (/Opening/.test(text)) g.seen.push(text);
    }).observe(g.document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  expect(await page.evaluate(() => (globalThis as unknown as { seen: string[] }).seen)).toEqual([]);
  await expect(message(page)).toBeEmpty();
});

test('a library book that can no longer be read offers to choose it again', async ({ page }) => {
  // Playwright can't drive the native File System Access picker: use the <input> fallback.
  await page.addInitScript(() => {
    delete (globalThis as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await page.getByRole('button', { name: 'Library' }).click();

  // The file "moved": its URL fails now.
  await page.unrouteAll();
  await page.route(`${PDF_ORIGIN}/**`, (route) => route.abort());
  const book = page.locator('.library__book', { hasText: 'right-labels' });
  const before = await book.boundingBox();
  await book.click();
  await expect(message(page)).toContainText('Choose it again to reopen it');
  await expect(message(page)).toHaveAttribute('data-tone', 'info');
  await expect(message(page)).toHaveCSS('color', rgb(await cssVar(page, '--color-text')));
  expect(await book.boundingBox()).toEqual(before);

  // Its action picks the file again (and closes the message).
  const chooser = page.waitForEvent('filechooser');
  await message(page)
    .getByRole('button', { name: /Choose “right-labels/ })
    .click();
  await chooser;
  await expect(message(page)).toHaveAttribute('data-shown', 'false');
});
