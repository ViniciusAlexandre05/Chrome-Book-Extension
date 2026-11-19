import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from './fixtures';
import { FIXTURES, PDF_ORIGIN, firstPagePainted, servePdf } from '../serve-pdf.ts';

const viewer = (id: string, file: string) =>
  `chrome-extension://${id}/viewer.html?file=${encodeURIComponent(file)}`;

test('a web PDF opens from viewer.html?file= (what the toolbar button does)', async ({
  context,
  extensionId,
}) => {
  await servePdf(context, 'right-labels');
  const page = await context.newPage();
  await page.goto(viewer(extensionId, `${PDF_ORIGIN}/right-labels.pdf`));
  await expect(page.getByRole('heading', { name: 'right-labels' })).toBeVisible();
  await expect.poll(() => firstPagePainted(page)).toBe(true);
});

test('a local PDF opens when file access is on', async ({ context, extensionId }) => {
  // Unpacked extensions loaded by Playwright have file access on by default.
  const page = await context.newPage();
  const local = pathToFileURL(path.join(FIXTURES, 'right-labels.pdf')).href;
  await page.goto(viewer(extensionId, local));
  await expect(page.getByRole('heading', { name: 'right-labels' })).toBeVisible();
  await expect.poll(() => firstPagePainted(page)).toBe(true);
});

test('a local PDF without file access explains how to allow it', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  // Simulate the default for users: "Allow access to file URLs" is off.
  await page.addInitScript(() => {
    const c = (globalThis as unknown as { chrome: { extension: Record<string, unknown> } }).chrome;
    c.extension.isAllowedFileSchemeAccess = () => Promise.resolve(false);
  });
  const local = pathToFileURL(path.join(FIXTURES, 'right-labels.pdf')).href;
  await page.goto(viewer(extensionId, local));
  await expect(
    page.getByRole('heading', { name: 'Allow access to files on this computer' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open extension settings' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('a site that blocks cross-origin reads offers to allow that one site', async ({
  context,
  extensionId,
}) => {
  // Playwright's fulfilled responses skip CORS checks, so simulate the block the way fetch()
  // reports it: a network error. Without host permission for the site, the card is offered.
  await context.route('https://strict.test/book.pdf', (route) => route.abort('accessdenied'));
  const page = await context.newPage();
  await page.goto(viewer(extensionId, 'https://strict.test/book.pdf'));
  await expect(page.getByRole('button', { name: 'Allow access to strict.test' })).toBeVisible();
});

test('a local PDF opened in the extension can be reopened from the Library', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  const local = pathToFileURL(path.join(FIXTURES, 'references.pdf')).href;
  await page.goto(viewer(extensionId, local));
  await expect.poll(() => firstPagePainted(page)).toBe(true);
  await page.waitForTimeout(500); // the handle key is saved in the background
  await page.goto(`chrome-extension://${extensionId}/viewer.html`);
  await page.getByRole('button', { name: /references/ }).click();
  await expect(page.getByRole('heading', { name: 'references' })).toBeVisible();
  await expect.poll(() => firstPagePainted(page)).toBe(true);
});
