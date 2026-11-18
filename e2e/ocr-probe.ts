import type { Page } from '@playwright/test';

/**
 * Draws a label like `(4.43)` on a canvas in the page and runs the host's bundled OCR on it
 * through `window.__readerOcrSelfTest` (installed with `?selftest`). Also reports whether any
 * request left the page's origin: OCR must never reach a CDN (no network at runtime).
 */
export async function ocrLabelInPage(
  page: Page,
  label: string,
): Promise<{ text: string; external: string[] }> {
  // Not URL.origin: Node reports it as "null" for chrome-extension:// pages.
  const { protocol, host } = new URL(page.url());
  const origin = `${protocol}//${host}/`;
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) external.push(r.url());
  });
  const text = await page.evaluate(async (l) => {
    type Host = {
      __readerOcrSelfTest?: (rgba: Uint8ClampedArray, w: number, h: number) => Promise<string>;
    };
    const host = globalThis as unknown as Host;
    // Minimal canvas typing: this file is typechecked without the DOM lib.
    type Ctx = {
      fillStyle: string;
      font: string;
      fillRect(x: number, y: number, w: number, h: number): void;
      fillText(t: string, x: number, y: number): void;
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    };
    type Canvas = new (w: number, h: number) => { getContext(type: '2d'): Ctx | null };
    const canvas = new (globalThis as unknown as { OffscreenCanvas: Canvas }).OffscreenCanvas(
      240,
      64,
    );
    const ctx = canvas.getContext('2d');
    if (!ctx || !host.__readerOcrSelfTest) throw new Error('self-test not installed');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 240, 64);
    ctx.fillStyle = 'black';
    ctx.font = '36px serif';
    ctx.fillText(l, 16, 46);
    const { data } = ctx.getImageData(0, 0, 240, 64);
    return host.__readerOcrSelfTest(data, 240, 64);
  }, label);
  return { text, external };
}
