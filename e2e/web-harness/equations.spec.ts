import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

async function openIndexedLongBook(page: Page) {
  await servePdf(page, 'long-book');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  // Wait for the whole book to be indexed ("…" goes away).
  await expect(page.getByText('2000 equations', { exact: true })).toBeVisible({ timeout: 90_000 });
}

test('Ctrl+E, type 4.43, Enter: the view is on the right page', async ({ page }) => {
  test.setTimeout(120_000);
  await openIndexedLongBook(page);
  await page.keyboard.press('Control+e');
  const dialog = page.getByRole('dialog', { name: 'Go to equation' });
  await expect(dialog).toBeVisible();
  await page.keyboard.type('4.43');
  await expect(dialog.getByRole('option').first()).toContainText('(4.43)');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  // (4.43) is defined on p. 142.
  await expect.poll(() => pagePainted(page, 141)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('142');
});

test('a reference click pins its equation; Go to jumps; Esc closes', async ({ page }) => {
  test.setTimeout(120_000);
  await openIndexedLongBook(page);
  await page.keyboard.press('Control+e');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Go to equation' })).toHaveCount(0);
  // Chapter 2 pages refer back to Eq. (1.1) on p. 1.
  await page.keyboard.press('g');
  await page.keyboard.type('41');
  await page.keyboard.press('Enter');
  await expect.poll(() => pagePainted(page, 40)).toBe(true);
  const link = page
    .locator('.page-scroller__page[data-page="40"] a.eq-link[data-label="1.1"]')
    .first();
  await expect(link).toBeAttached();
  await link.click();
  const win = page.getByRole('dialog', { name: 'Equation (1.1)' });
  await expect(win).toBeVisible();
  await expect(win).toContainText('p. 1');
  // Pinning doesn't move the reader.
  await expect(page.getByLabel('Page number')).toHaveValue('41');
  await win.getByRole('button', { name: 'Go to' }).click();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('1');
  await page.keyboard.press('Escape');
  await expect(win).toHaveCount(0);
});

test('pin 3 windows, drag one, reload: all 3 restored where they were', async ({ page }) => {
  test.setTimeout(150_000);
  await openIndexedLongBook(page);
  for (const label of ['1.1', '4.43', '12.7']) {
    await page.keyboard.press('Control+e');
    await page.keyboard.type(label);
    await expect(
      page.getByRole('dialog', { name: 'Go to equation' }).getByRole('option').first(),
    ).toContainText(`(${label})`);
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByRole('dialog', { name: `Equation (${label})` })).toBeVisible();
  }
  const moved = page.getByRole('dialog', { name: 'Equation (4.43)' });
  const bar = moved.locator('.eq-window__bar');
  const box = await bar.boundingBox();
  if (!box) throw new Error('no title bar');
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 180, box.y + 200, { steps: 5 });
  await page.mouse.up();
  const before = await moved.boundingBox();
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  for (const label of ['1.1', '4.43', '12.7']) {
    await expect(page.getByRole('dialog', { name: `Equation (${label})` })).toBeVisible();
  }
  const after = await page.getByRole('dialog', { name: 'Equation (4.43)' }).boundingBox();
  expect(after?.x).toBeCloseTo(before?.x ?? NaN, 0);
  expect(after?.y).toBeCloseTo(before?.y ?? NaN, 0);
  // The crop comes back too once the index is loaded.
  await expect(
    page.getByRole('dialog', { name: 'Equation (12.7)' }).locator('canvas.eq-crop'),
  ).toBeVisible({ timeout: 30_000 });
});

/** Width of the crop shown in a window, CSS px. */
async function cropWidth(page: Page, label: string): Promise<number> {
  const canvas = page
    .getByRole('dialog', { name: `Equation (${label})` })
    .locator('canvas.eq-crop');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  return (await canvas.boundingBox())?.width ?? 0;
}

test('an adjusted crop persists and survives re-indexing', async ({ page }) => {
  test.setTimeout(240_000);
  await openIndexedLongBook(page);
  await page.keyboard.press('Control+e');
  await page.keyboard.type('4.43');
  await page.keyboard.press('Shift+Enter');
  const win = page.getByRole('dialog', { name: 'Equation (4.43)' });
  const before = await cropWidth(page, '4.43');
  await win.getByRole('button', { name: 'Adjust' }).click();
  const right = win.getByRole('slider', { name: 'right edge' });
  await right.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft'); // 20 pt narrower
  await win.getByRole('button', { name: 'Save crop' }).click();
  // 20 pt at 1.5 CSS px/pt.
  await expect.poll(() => cropWidth(page, '4.43')).toBeCloseTo(before - 30, -1);
  // Throw the index away: the book is indexed again from scratch on reload.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        // e2e is typed without the DOM lib: just the IndexedDB calls used here.
        type Req<T> = { result: T; error: unknown; onsuccess: () => void; onerror: () => void };
        type Tx = {
          objectStore(name: string): { clear(): void };
          oncomplete: () => void;
          onerror: () => void;
          error: unknown;
        };
        type Db = { transaction(store: string, mode: 'readwrite'): Tx; close(): void };
        const idb = (globalThis as unknown as { indexedDB: { open(name: string): Req<Db> } })
          .indexedDB;
        const open = idb.open('reader');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('equationIndex', 'readwrite');
          tx.objectStore('equationIndex').clear();
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.getByText('2000 equations', { exact: true })).toBeVisible({ timeout: 90_000 });
  expect(await cropWidth(page, '4.43')).toBeCloseTo(before - 30, -1);
  // Reset brings the detected crop back.
  await win.getByRole('button', { name: 'Adjust' }).click();
  await win.getByRole('button', { name: 'Reset' }).click();
  await expect.poll(() => cropWidth(page, '4.43')).toBeCloseTo(before, -1);
});

test('add an equation manually: draw its box, type its label', async ({ page }) => {
  test.setTimeout(120_000);
  await openIndexedLongBook(page);
  await page.getByRole('button', { name: 'Contents' }).click();
  await page.getByRole('tab', { name: 'Equations' }).click();
  await page.getByRole('button', { name: 'Add equation manually…' }).click();
  const overlay = page.getByRole('dialog', { name: 'Add equation' });
  await expect(overlay).toBeVisible();
  const r = await page.locator('.page-scroller__page[data-page="0"]').boundingBox();
  if (!r) throw new Error('page 0 not on screen');
  // The page is taller than the view: stay within its visible top part.
  await page.mouse.move(r.x + r.width * 0.2, r.y + 200);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.7, r.y + 260, { steps: 4 });
  await page.mouse.up();
  const field = overlay.getByLabel('Label');
  await expect(field).toBeFocused();
  await field.fill('nope');
  await page.keyboard.press('Enter');
  await expect(overlay.getByRole('alert')).toBeVisible();
  await field.fill('(99.1)');
  await page.keyboard.press('Enter');
  await expect(overlay).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Equation (99.1)' })).toBeVisible();
  await expect(page.getByText('2001 equations', { exact: true })).toBeVisible();
  // It's stored: still there after a reload.
  await page.reload();
  await expect(page.getByText('2001 equations', { exact: true })).toBeVisible({ timeout: 90_000 });
});

test('type a note, close the window, reopen it: the text is there', async ({ page }) => {
  test.setTimeout(120_000);
  await openIndexedLongBook(page);
  const pin = async (label: string) => {
    await page.keyboard.press('Control+e');
    await page.keyboard.type(label);
    await expect(
      page.getByRole('dialog', { name: 'Go to equation' }).getByRole('option').first(),
    ).toContainText(`(${label})`);
    await page.keyboard.press('Shift+Enter');
    return page.getByRole('dialog', { name: `Equation (${label})` });
  };
  let win = await pin('4.43');
  const note = win.getByLabel('Note for (4.43)');
  await note.click();
  // Typing in the note doesn't trigger book shortcuts ("g" = go to page).
  await page.keyboard.type('angular velocity, used in 5.2');
  await expect(page.getByLabel('Page number')).not.toBeFocused();
  // Closed right away: before the 500 ms autosave fired.
  await win.getByRole('button', { name: 'Close equation (4.43)' }).click();
  await expect(win).toHaveCount(0);
  win = await pin('4.43');
  await expect(win.getByLabel('Note for (4.43)')).toHaveValue('angular velocity, used in 5.2');
  // And it's stored: listed in the Notes tab after a reload.
  await win.getByLabel('Note for (4.43)').fill('edited, then reloaded at once');
  await page.reload();
  await page.getByRole('button', { name: 'Contents' }).click();
  await page.getByRole('tab', { name: 'Notes' }).click();
  const list = page.getByRole('list', { name: 'Notes' });
  await expect(list.getByRole('button', { name: /(4.43)/ })).toContainText(
    'edited, then reloaded at once',
  );
  await list.getByRole('button', { name: /(4.43)/ }).click();
  await expect(
    page.getByRole('dialog', { name: 'Equation (4.43)' }).getByLabel('Note for (4.43)'),
  ).toHaveValue('edited, then reloaded at once');
});

test('the Equations tab lists, searches and jumps', async ({ page }) => {
  test.setTimeout(120_000);
  await openIndexedLongBook(page);
  await page.getByRole('button', { name: 'Contents' }).click();
  await page.getByRole('tab', { name: 'Equations' }).click();
  await page.getByLabel('Find equation').fill('12.7');
  const list = page.getByRole('list', { name: 'Equations' });
  await list
    .getByRole('button', { name: /\(12\.7\)/ })
    .first()
    .click();
  await expect.poll(() => pagePainted(page, 443)).toBe(true);
  await expect(page.getByLabel('Page number')).toHaveValue('444');
});

test('a crop fix survives a reload right after Save', async ({ page }) => {
  test.setTimeout(120_000);
  await openIndexedLongBook(page);
  await page.keyboard.press('Control+e');
  await page.keyboard.type('4.43');
  await page.keyboard.press('Shift+Enter');
  const win = page.getByRole('dialog', { name: 'Equation (4.43)' });
  const before = await cropWidth(page, '4.43');
  await win.getByRole('button', { name: 'Adjust' }).click();
  await win.getByRole('slider', { name: 'right edge' }).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
  await win.getByRole('button', { name: 'Save crop' }).click();
  await page.reload(); // no pause: the write must already be on its way
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect
    .poll(() => cropWidth(page, '4.43'), { timeout: 60_000 })
    .toBeCloseTo(before - 30, -1);
});

test('equation lists show the book’s printed page numbers (manual "page 1 is PDF page")', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await openIndexedLongBook(page);
  const search = async () => {
    await page.keyboard.press('Control+e');
    const dialog = page.getByRole('dialog', { name: 'Go to equation' });
    await page.keyboard.type('12.7');
    const text = await dialog.getByRole('option').first().textContent();
    await page.keyboard.press('Escape');
    return text ?? '';
  };
  // long-book prints the PDF's own numbers: detection must not invent an offset.
  await page.waitForTimeout(2500); // detection runs ~1.5 s after open
  expect(await search()).toContain('p. 444');

  // The book's page 1 is PDF page 5: (12.7) on PDF page 444 is printed page 440.
  await page.getByRole('button', { name: 'Appearance' }).click();
  const field = page.getByLabel('Book page 1 is PDF page');
  await field.fill('5');
  await field.press('Enter');
  await page.keyboard.press('Escape');
  expect(await search()).toContain('p. 440');
  // Pages before printed page 1 say so; markers get printed names.
  await page.getByLabel('Page number').fill('2');
  await page.getByLabel('Page number').press('Enter');
  await page.getByLabel('Pages', { exact: true }).focus();
  await page.keyboard.press('Alt+m');
  await expect(
    page.getByRole('navigation', { name: 'Markers' }).getByRole('button', { name: 'PDF p. 2' }),
  ).toBeVisible();

  // Saved per book; cleared field = automatic again.
  await page.reload();
  await expect.poll(() => pagePainted(page, 1)).toBe(true);
  await expect(page.getByText('2000 equations', { exact: true })).toBeVisible({ timeout: 90_000 });
  expect(await search()).toContain('p. 440');
  await page.getByRole('button', { name: 'Appearance' }).click();
  await page.getByLabel('Book page 1 is PDF page').fill('');
  await page.getByLabel('Book page 1 is PDF page').press('Enter');
  await page.keyboard.press('Escape');
  expect(await search()).toContain('p. 444');
});
