import { test, expect } from '@playwright/test';
import { ocrLabelInPage } from '../ocr-probe.ts';

test('bundled label OCR reads a label, with no network beyond the page', async ({ page }) => {
  await page.goto('/?selftest');
  const { text, external } = await ocrLabelInPage(page, '(4.43)');
  expect(text).toBe('(4.43)');
  expect(external).toEqual([]);
});
