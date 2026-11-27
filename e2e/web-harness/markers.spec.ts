import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

async function openLongBook(page: Page) {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
}

const pages = (page: Page) => page.getByLabel('Pages', { exact: true });
const scrollTop = (page: Page) => pages(page).evaluate((el) => el.scrollTop);
const bar = (page: Page) => page.getByRole('navigation', { name: 'Markers' });

async function goToPage(page: Page, n: number) {
  await page.keyboard.press('g');
  await page.keyboard.type(String(n));
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Page number')).toHaveValue(String(n));
}

test('marker → jump away → back to the marker → Return lands at the exact scroll position', async ({
  page,
}) => {
  await openLongBook(page);
  await goToPage(page, 74);
  await pages(page).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300); // position settles (debounced)
  const atMarker = await scrollTop(page);
  await page.keyboard.press('Alt+m');
  const chip = bar(page).getByRole('button', { name: 'p. 74' });
  await expect(chip).toBeVisible();

  await goToPage(page, 300);
  await pages(page).focus();
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(300);
  const reading = await scrollTop(page);

  await chip.click();
  await expect.poll(() => scrollTop(page)).toBeCloseTo(atMarker, 0);
  await expect.poll(() => pagePainted(page, 73)).toBe(true);
  await page.keyboard.press('Alt+Backspace');
  await expect.poll(() => scrollTop(page)).toBeCloseTo(reading, 0);
  // And Return flips back to the marker.
  await bar(page).getByRole('button', { name: 'Return', exact: true }).click();
  await expect.poll(() => scrollTop(page)).toBeCloseTo(atMarker, 0);
});

test('Alt+1…9 jump to markers; the sidebar renames, recolors, reorders and deletes; all saved', async ({
  page,
}) => {
  await openLongBook(page);
  for (const n of [10, 20, 30]) {
    await goToPage(page, n);
    await pages(page).focus();
    await page.keyboard.press('Alt+m');
    await expect(bar(page).getByRole('button', { name: `p. ${n}` })).toBeVisible();
  }
  await page.keyboard.press('Alt+2');
  await expect(page.getByLabel('Page number')).toHaveValue('20');

  await page.getByRole('button', { name: 'Contents' }).click();
  await page.getByRole('tab', { name: 'Markers' }).click();
  const name = page.getByLabel('Name of marker p. 20');
  await name.fill('Jacobian');
  await name.press('Enter');
  await expect(bar(page).getByRole('button', { name: 'Jacobian' })).toBeVisible();
  await page
    .getByRole('radiogroup', { name: 'Color of Jacobian' })
    .getByRole('radio', { name: 'Color 6' })
    .click();
  await page.getByRole('button', { name: 'Move Jacobian up' }).click();
  await page.getByRole('button', { name: 'Delete marker p. 30' }).click();
  const chips = bar(page).getByRole('listitem');
  await expect(chips).toHaveText(['Jacobian', 'p. 10']);

  await page.reload();
  await expect.poll(() => pagePainted(page, 19)).toBe(true);
  await expect(bar(page).getByRole('listitem')).toHaveText(['Jacobian', 'p. 10']);
  await page.getByRole('button', { name: 'Contents' }).click();
  await page.getByRole('tab', { name: 'Markers' }).click();
  await expect(
    page
      .getByRole('radiogroup', { name: 'Color of Jacobian' })
      .getByRole('radio', { name: 'Color 6' }),
  ).toHaveAttribute('aria-checked', 'true');
  // Alt+1 is now the first marker in the bar.
  await pages(page).focus();
  await page.keyboard.press('Alt+1');
  await expect(page.getByLabel('Page number')).toHaveValue('20');
});

test('markers added in quick succession get different colors and keep their order', async ({
  page,
}) => {
  await openLongBook(page);
  for (const n of [12, 74, 140]) {
    await page.keyboard.press('g');
    await page.keyboard.type(String(n));
    await page.keyboard.press('Enter');
    await pages(page).focus();
    await page.keyboard.press('Alt+m'); // no waiting for the save in between
  }
  const chips = bar(page).getByRole('button', { name: /^p\. / });
  await expect(chips).toHaveText(['p. 12', 'p. 74', 'p. 140']);
  const colors = await chips.evaluateAll((els) =>
    els.map((el) =>
      (
        globalThis as unknown as {
          getComputedStyle(e: unknown): { getPropertyValue(n: string): string };
        }
      )
        .getComputedStyle(el)
        .getPropertyValue('--marker-color'),
    ),
  );
  expect(new Set(colors).size).toBe(3);
});

const chipVars = (page: Page, name: string) =>
  bar(page)
    .getByRole('button', { name, exact: true })
    .evaluate((el) => {
      const s = (el as unknown as { style: { getPropertyValue(p: string): string } }).style;
      return {
        color: s.getPropertyValue('--marker-color'),
        dot: s.getPropertyValue('--marker-dot'),
      };
    });

test('the chip menu (right-click) recolors the marker and its dot separately; saved', async ({
  page,
}) => {
  await openLongBook(page);
  await goToPage(page, 12);
  await pages(page).focus();
  await page.keyboard.press('Alt+m');
  const chip = bar(page).getByRole('button', { name: 'p. 12', exact: true });
  await chip.click({ button: 'right' });
  const menu = page.getByRole('dialog', { name: 'Marker p. 12' });
  await expect(menu).toBeVisible();
  await menu.getByRole('radio', { name: 'Marker color: color 3' }).click();
  await menu.getByRole('radio', { name: 'Dot color: color 5' }).click();
  await expect(menu.getByRole('radio', { name: 'Dot color: color 5' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  expect(await chipVars(page, 'p. 12')).toEqual({
    color: 'var(--color-marker-3)',
    dot: 'var(--color-marker-5)',
  });
  // Esc closes and gives focus back to the chip.
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(chip).toBeFocused();

  await page.reload();
  await expect.poll(() => pagePainted(page, 11)).toBe(true);
  expect(await chipVars(page, 'p. 12')).toEqual({
    color: 'var(--color-marker-3)',
    dot: 'var(--color-marker-5)',
  });
});

test('the chip menu renames and deletes; Undo brings the marker back; deletes survive a reload', async ({
  page,
}) => {
  await openLongBook(page);
  for (const n of [5, 6]) {
    await goToPage(page, n);
    await pages(page).focus();
    await page.keyboard.press('Alt+m');
  }
  // Keyboard: Shift+F10 on the focused chip opens the same menu.
  await bar(page).getByRole('button', { name: 'p. 5', exact: true }).focus();
  await page.keyboard.press('Shift+F10');
  const menu = page.getByRole('dialog', { name: 'Marker p. 5' });
  await expect(menu).toBeVisible();
  await menu.getByLabel('Name').fill('Lemma');
  await menu.getByLabel('Name').press('Enter');
  await expect(bar(page).getByRole('button', { name: 'Lemma', exact: true })).toBeVisible();

  await page.getByRole('dialog').getByRole('button', { name: 'Delete marker' }).click();
  await expect(bar(page).getByRole('button', { name: 'Lemma', exact: true })).toHaveCount(0);
  await bar(page).getByRole('button', { name: 'Undo' }).click();
  await expect(bar(page).getByRole('button', { name: 'Lemma', exact: true })).toBeVisible();

  // Delete p. 6 for good, then reload: Lemma stays, p. 6 is gone.
  await bar(page).getByRole('button', { name: 'p. 6', exact: true }).click({ button: 'right' });
  await page
    .getByRole('dialog', { name: 'Marker p. 6' })
    .getByRole('button', { name: 'Delete marker' })
    .click();
  await page.reload();
  await expect.poll(() => pagePainted(page, 5)).toBe(true);
  await expect(bar(page).getByRole('button', { name: 'Lemma', exact: true })).toBeVisible();
  await expect(bar(page).getByRole('button', { name: 'p. 6', exact: true })).toHaveCount(0);
});
