import { test, expect } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T2.4.5: a folder's Annotations tab lists its books' equation notes, markers and inked pages;
// filters by type; a row opens the book there (a note opens its equation).

test('annotations: list, filter, and jump to a note and a marker', async ({ page }) => {
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  await expect(page.getByText('24 equations', { exact: true })).toBeVisible({ timeout: 30_000 });

  // A note on (4.57), on PDF page 4.
  await page.keyboard.press('Control+e');
  await page.keyboard.type('4.57');
  await expect(
    page.getByRole('dialog', { name: 'Go to equation' }).getByRole('option').first(),
  ).toContainText('(4.57)');
  await page.keyboard.press('Shift+Enter');
  const win = page.getByRole('dialog', { name: 'Equation (4.57)' });
  await win.getByLabel('Note for (4.57)').fill('rotation about z');
  await win.getByRole('button', { name: 'Close' }).click();

  // A marker on page 3.
  await page.getByLabel('Page number').fill('3');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Alt+m');
  await expect(page.getByRole('button', { name: 'p. 3', exact: true })).toBeVisible();

  // A folder with the book.
  await page.getByRole('button', { name: 'Library' }).click();
  await page.getByRole('button', { name: '+ New folder' }).click();
  await page.getByLabel('Name').fill('Robotics');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Add books from library' }).click();
  const add = page.getByRole('dialog', { name: 'Add books from library' });
  await add.getByLabel('right-labels').check();
  await add.getByRole('button', { name: 'Add' }).click();

  await page.getByRole('tab', { name: 'Annotations' }).click();
  const list = page.getByRole('list', { name: 'Annotations' });
  const rows = list.getByRole('button');
  await expect(rows).toHaveCount(2);
  // By page: the marker (page 3) before the note (page 4).
  await expect(rows.nth(0)).toContainText('p. 3');
  await expect(rows.nth(0)).toContainText('Marker · right-labels · p. 3');
  await expect(rows.nth(1)).toContainText('(4.57) rotation about z');
  await expect(rows.nth(1)).toContainText('Note · right-labels · p. 4');
  await expect(page.getByText('Inked pages (0)')).toBeVisible();

  // Filter: notes only.
  await page.getByText('Notes (1)').click();
  await expect(rows).toHaveCount(1);
  await page.getByText('Markers (1)').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Marker');

  // A marker row opens the book at the marker.
  await rows.first().click();
  await expect(page.getByLabel('Page number')).toHaveValue('3');

  // A note row opens the book with the note's equation.
  await page.getByRole('button', { name: 'Library' }).click();
  await page.getByRole('tab', { name: 'Annotations' }).click();
  await list.getByRole('button', { name: /rotation about z/ }).click();
  const opened = page.getByRole('dialog', { name: 'Equation (4.57)' });
  await expect(opened).toBeVisible();
  await expect(opened.getByLabel('Note for (4.57)')).toHaveValue('rotation about z');
  await expect(page.getByLabel('Page number')).toHaveValue('4');
});

test('annotations: an empty folder and books without any say so', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ New folder' }).click();
  await page.getByLabel('Name').fill('Empty');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('tab', { name: 'Annotations' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('Add books to this folder');
});
