import { test, expect, type Page } from '@playwright/test';
import { PDF_ORIGIN, pagePainted, servePdf } from '../serve-pdf.ts';

// T2.8.3: icon buttons show their name when held (touch, S Pen), hovered (mouse) or focused
// (keyboard). A hold shows the name and doesn't press the button; a quick tap acts at once.

const hint = (page: Page) => page.locator('.hold-hint');

async function openBook(page: Page, theme = 'paper') {
  await servePdf(page, 'right-labels');
  await page.goto(`/?theme=${theme}&file=${encodeURIComponent(`${PDF_ORIGIN}/right-labels.pdf`)}`);
  await expect.poll(() => pagePainted(page, 0)).toBe(true);
  // The equation count appearing shifts the toolbar: let it settle before pointing at buttons.
  await expect(page.locator('.book-view__index')).toHaveText(/[0-9]+ equations$/);
}

/** A finger held still on the element's center for `ms`, through CDP (real touch events). */
async function touchHold(page: Page, selector: string, ms: number) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`${selector} not on screen`);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 800, height: 1261 } });

  test('holding a button shows its name and does not press it; a tap presses it', async ({
    page,
  }) => {
    await openBook(page);
    const contents = page.getByRole('button', { name: 'Contents' });
    await expect(contents).toHaveAttribute('aria-pressed', 'false');

    // Hold: the name appears above the button while held…
    const held = touchHold(page, '.book-view__bar [aria-label="Contents"]', 900);
    await expect(hint(page)).toHaveAttribute('data-shown', 'true');
    await expect(hint(page)).toHaveText('Contents');
    const hintBox = await hint(page).boundingBox();
    const buttonBox = await contents.boundingBox();
    expect(hintBox && buttonBox).toBeTruthy();
    if (hintBox && buttonBox) {
      // Above the button, or below it when the button is at the top of the screen.
      expect(hintBox.y + hintBox.height <= buttonBox.y || hintBox.y >= buttonBox.y).toBe(true);
      expect(hintBox.x).toBeGreaterThanOrEqual(8);
    }
    await held;
    // …and goes away on release, without pressing the button.
    await expect(hint(page)).toHaveAttribute('data-shown', 'false');
    await page.waitForTimeout(300);
    await expect(contents).toHaveAttribute('aria-pressed', 'false');

    // A quick tap acts at once, with no hint.
    await contents.tap();
    await expect(contents).toHaveAttribute('aria-pressed', 'true');
    await expect(hint(page)).not.toHaveAttribute('data-shown', 'true');
  });
});

test('mouse: hovering shows the name after a moment; clicking acts at once', async ({ page }) => {
  await openBook(page);
  const ink = page.getByRole('button', { name: 'Ink', exact: true });
  await ink.hover();
  await expect(hint(page)).toHaveAttribute('data-shown', 'true');
  await expect(hint(page)).toHaveText('Ink tools');
  await ink.click();
  await expect(ink).toHaveAttribute('aria-pressed', 'true');
  await expect(hint(page)).toHaveAttribute('data-shown', 'false');
  // The ink toolbar's icon-only buttons say what they do, with their shortcut.
  await page.getByRole('button', { name: 'Undo ink' }).hover();
  await expect(hint(page)).toHaveText('Undo ink (Ctrl+Z)');
});

for (const theme of ['paper', 'sepia', 'dusk', 'night']) {
  test(`keyboard focus shows the name, in the theme's colors (${theme})`, async ({ page }) => {
    await openBook(page, theme);
    await page.getByRole('button', { name: 'Library' }).focus();
    await page.keyboard.press('Tab'); // keyboard focus (focus-visible) on Contents
    await expect(page.getByRole('button', { name: 'Contents' })).toBeFocused();
    await expect(hint(page)).toHaveAttribute('data-shown', 'true');
    await expect(hint(page)).toHaveText('Contents');
    const [color, text] = await hint(page).evaluate((el) => {
      const g = globalThis as unknown as {
        getComputedStyle(e: unknown): { color: string; getPropertyValue(p: string): string };
        document: { documentElement: unknown };
      };
      return [
        g.getComputedStyle(el).color,
        g.getComputedStyle(g.document.documentElement).getPropertyValue('--color-text').trim(),
      ];
    });
    const n = Number.parseInt(text.slice(1), 16);
    expect(color).toBe(`rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`);
    await page.keyboard.press('Tab'); // focus moves on: the hint goes away
    await expect(hint(page)).toHaveAttribute('data-shown', 'false');
  });
}
