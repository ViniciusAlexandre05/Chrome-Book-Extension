import { test, expect, type Locator } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T2.8.2: views cross-fade and windows rise in, briefly; Fast mode (Appearance › Screen ›
// Transitions) and reduce-motion turn every animation off.

const animation = (l: Locator) =>
  l.evaluate((el) => {
    const cs = (
      globalThis as unknown as {
        getComputedStyle(e: unknown): { animationName: string; animationDuration: string };
      }
    ).getComputedStyle(el);
    return { name: cs.animationName, duration: cs.animationDuration };
  });

test('windows and views animate briefly; Fast mode turns it off and is remembered', async ({
  page,
}) => {
  await servePdf(page, 'right-labels');
  await page.goto(`/?file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);

  expect(await animation(page.locator('.book-view'))).toEqual({
    name: 'motion-fade-in',
    duration: '0.18s',
  });
  await page.getByRole('button', { name: 'Appearance' }).click();
  const panel = page.locator('.appearance__panel');
  expect(await animation(panel)).toEqual({ name: 'motion-rise-in', duration: '0.16s' });

  await panel.getByRole('radio', { name: 'Fast (no animations)' }).check();
  expect((await animation(panel)).duration).toBe('0s');
  expect((await animation(page.locator('.book-view'))).duration).toBe('0s');

  // Saved: still fast after a reload, on the start screen too.
  await page.waitForTimeout(600);
  await page.goto('/');
  expect((await animation(page.locator('.reader-shell'))).duration).toBe('0s');
  await page.getByRole('button', { name: 'Appearance' }).click();
  await expect(panel.getByRole('radio', { name: 'Fast (no animations)' })).toBeChecked();
  await panel.getByRole('radio', { name: 'Smooth' }).check();
  expect((await animation(page.locator('.reader-shell'))).duration).toBe('0.18s');
});

test('reduce-motion implies Fast mode', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  expect((await animation(page.locator('.reader-shell'))).duration).toBe('0s');
  await page.getByRole('button', { name: 'Appearance' }).click();
  expect((await animation(page.locator('.appearance__panel'))).duration).toBe('0s');
});
