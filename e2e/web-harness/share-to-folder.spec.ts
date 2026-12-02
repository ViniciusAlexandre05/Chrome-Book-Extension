import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { FIXTURES } from '../serve-pdf.ts';

// T2.4.4: Android's "Share → Add to folder…" (simulated by the harness's `?share=1` hook) and the
// Files · Notebooks · Annotations tabs inside a folder.

interface Shared {
  name: string;
  type: string;
  bytes: number[];
}

const PY: Shared = {
  name: 'lab.py',
  type: 'text/x-python',
  bytes: [...Buffer.from('print("hello")\n')],
};
const TXT: Shared = { name: 'notes.txt', type: 'text/plain', bytes: [...Buffer.from('notes\n')] };
const PDF: Shared = {
  name: 'right-labels.pdf',
  type: 'application/pdf',
  bytes: [...readFileSync(path.join(FIXTURES, 'right-labels.pdf'))],
};

async function share(page: Page, files: Shared[], failed = 0) {
  await page.evaluate(
    async ({ files, failed }) => {
      const list = files.map((f) => new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
      const g = globalThis as { __readerShare?: (files: File[], failed: number) => Promise<void> };
      await g.__readerShare?.(list, failed);
    },
    { files, failed },
  );
}

test('share files into a new folder, then the folder tabs', async ({ page }) => {
  // Re-rendering the folder (a tab switch) once looped forever through the thumbnail effect.
  const loops: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('Maximum update depth')) loops.push(m.text());
  });
  await page.goto('/?share=1');
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();

  await share(page, [PY, TXT], 1);
  const sheet = page.getByRole('dialog', { name: 'Add to folder' });
  await expect(sheet).toContainText('2 files');
  await expect(sheet).toContainText('one more couldn’t be read');
  // No folder yet: straight to naming a new one.
  await sheet.getByLabel('Name').fill('Lab');
  await sheet.getByRole('button', { name: 'Create and add' }).click();

  await expect(sheet).toBeHidden();
  await expect(page.locator('.status-layer__msg')).toContainText(
    'Added 2 files to “Lab”. One couldn’t be read.',
  );
  await expect(page.getByRole('heading', { name: 'Lab' })).toBeVisible();
  const files = page.getByRole('list', { name: 'Images and files in Lab' });
  await expect(files.getByRole('button', { name: /^lab\.py/ })).toBeVisible();
  await expect(files.getByRole('button', { name: /^notes\.txt/ })).toBeVisible();

  // Tabs: click, arrow keys, and back to Files.
  const tabs = page.getByRole('tablist', { name: 'Folder contents' });
  await expect(tabs.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true');
  await tabs.getByRole('tab', { name: 'Notebooks' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('Notebooks are on the way');
  await expect(files).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Annotations' })).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('Add books to this folder');
  await page.keyboard.press('Home');
  await expect(tabs.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true');
  await expect(files).toBeVisible();
  expect(loops).toEqual([]);

  // Kept after a reload.
  await page.reload();
  await page.getByRole('button', { name: /^Lab/ }).click();
  await expect(files.getByRole('button', { name: /^lab\.py/ })).toBeVisible();
});

test('a shared PDF can just be read; a share while reading leaves the book open', async ({
  page,
}) => {
  await page.goto('/?share=1');
  await page.getByRole('button', { name: '+ New folder' }).click();
  await page.getByLabel('Name').fill('Robotics');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: '← All folders' }).click();

  // Esc cancels: nothing is added.
  await share(page, [PY]);
  const sheet = page.getByRole('dialog', { name: 'Add to folder' });
  await expect(sheet).toContainText('“lab.py”');
  await expect(sheet.getByRole('button', { name: 'Just read it' })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Robotics' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: /^Robotics/ })).toContainText('Empty');

  // One PDF: "Just read it" opens it.
  await share(page, [PDF]);
  await sheet.getByRole('button', { name: 'Just read it' }).click();
  await expect(page.getByRole('main', { name: 'right-labels' })).toBeVisible();

  // Sharing while reading: the book stays open until "Open folder".
  await share(page, [PY]);
  await sheet.getByRole('button', { name: 'Robotics' }).click();
  const message = page.locator('.status-layer__msg');
  await expect(message).toContainText('Added one file to “Robotics”.');
  await expect(page.getByRole('main', { name: 'right-labels' })).toBeVisible();
  await message.getByRole('button', { name: 'Open folder' }).click();
  await expect(page.getByRole('heading', { name: 'Robotics' })).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Images and files in Robotics' }).getByRole('button', {
      name: /^lab\.py/,
    }),
  ).toBeVisible();
});

test('a share without files only says so', async ({ page }) => {
  await page.goto('/?share=1');
  await expect(page.getByRole('heading', { name: 'Folders' })).toBeVisible();
  await share(page, []);
  await expect(page.locator('.status-layer__msg')).toContainText('only files go into folders');
  await expect(page.getByRole('dialog', { name: 'Add to folder' })).toHaveCount(0);
});
