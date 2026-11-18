import { test, expect } from './fixtures';
import { ocrLabelInPage } from '../ocr-probe.ts';

test('bundled label OCR runs under the MV3 CSP', async ({ context, extensionId }) => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(`chrome-extension://${extensionId}/viewer.html?selftest`);
  const { text, external } = await ocrLabelInPage(page, '(12.105)');
  expect(text).toBe('(12.105)');
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
