import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, Page, Route } from '@playwright/test';

export const FIXTURES = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/synthetic',
);

/** Fake origin for test PDFs; requests to it never reach the network. */
export const PDF_ORIGIN = 'https://pdfs.test';

/**
 * Serves a fixture PDF at `${PDF_ORIGIN}/<name>.pdf`, honouring `Range: bytes=a-b` like a real
 * server, so the ranged-loading path is exercised. Returns the list of served ranges.
 */
export async function servePdf(
  target: Page | BrowserContext,
  name: string,
  /** Serve these bytes instead of the fixture file (a PDF built in the test). */
  bytes?: Uint8Array,
): Promise<string[]> {
  const body = bytes ? Buffer.from(bytes) : readFileSync(path.join(FIXTURES, `${name}.pdf`));
  const ranges: string[] = [];
  await target.route(`${PDF_ORIGIN}/${name}.pdf`, async (route: Route) => {
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers()['range'] ?? '');
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
      'Accept-Ranges': 'bytes',
      'Content-Type': 'application/pdf',
    };
    if (!range) {
      ranges.push('all');
      await route.fulfill({ status: 200, headers, body });
      return;
    }
    const start = Number(range[1]);
    const end = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
    ranges.push(`${start}-${end}`);
    await route.fulfill({
      status: 206,
      headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${body.length}` },
      body: body.subarray(start, end + 1),
    });
  });
  return ranges;
}

/** True once the page's first canvas has real content (not one flat color). */
export async function firstPagePainted(page: Page): Promise<boolean> {
  return pagePainted(page, 0);
}

/** True once page `index`'s canvas is on screen with real content (not one flat color). */
export async function pagePainted(page: Page, index: number): Promise<boolean> {
  return page.evaluate((i) => {
    type C2D = {
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    };
    type Canvas = { width: number; height: number; getContext(t: '2d'): C2D | null };
    const doc = (globalThis as unknown as { document: { querySelector(s: string): Canvas | null } })
      .document;
    const c = doc.querySelector(`canvas[data-page="${i}"]`);
    if (!c || c.width === 0) return false;
    const ctx = c.getContext('2d');
    if (!ctx) return false;
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    const first = data[0];
    for (let k = 0; k < data.length; k += 4 * 97) if (data[k] !== first) return true;
    return false;
  }, index);
}

/** Average luma (0–255) of the first page canvas, to check theme recoloring on real pixels. */
export async function firstPageLuma(page: Page): Promise<number> {
  return page.evaluate(() => {
    type C2D = {
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    };
    type Canvas = { width: number; height: number; getContext(t: '2d'): C2D | null };
    const doc = (globalThis as unknown as { document: { querySelector(s: string): Canvas | null } })
      .document;
    const c = doc.querySelector('canvas[data-page="0"]');
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return -1;
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    let sum = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 4 * 31) {
      sum += 0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0);
      n++;
    }
    return sum / n;
  });
}
