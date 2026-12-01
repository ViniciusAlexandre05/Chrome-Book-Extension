import { PDF_ORIGIN, servePdf } from '../../e2e/serve-pdf.ts';
import type { Scenario } from '../lib/context.ts';

/**
 * §10.2 pen latency (T1.5.4): writing must never drop a frame. Twelve handwriting-like pen
 * strokes (pointerType pen, varying pressure) through CDP, on a page that already holds the
 * earlier ones: every sample redraws the wet stroke, every pen-up bakes it into the page.
 * Frames and long tasks are sampled while writing.
 */
export const inkLatency: Scenario = {
  name: 'ink-latency',
  description: 'Write 12 pen strokes (40 samples each) on page 1 of the 1,000-page book',
  async run(ctx) {
    const { page } = ctx;
    await servePdf(page, 'long-book');
    await page.goto(`${ctx.baseUrl}?file=${encodeURIComponent(`${PDF_ORIGIN}/long-book.pdf`)}`);
    await ctx.markTime('first-page-rendered');
    await ctx.markTime('book-settled', 30_000);
    await page.waitForTimeout(500);
    const box = await page.locator('.page-scroller__page[data-page="0"]').first().boundingBox();
    if (!box) throw new Error('page 1 not laid out');
    const cdp = await page.context().newCDPSession(page);
    const send = (
      type: 'mousePressed' | 'mouseMoved' | 'mouseReleased',
      x: number,
      y: number,
      force: number,
      buttons = 1,
    ) =>
      cdp.send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        pointerType: 'pen',
        button: 'left',
        buttons,
        clickCount: 1,
        force,
      });
    const since = await page.evaluate(() => performance.now());
    const frames = await ctx.measureFrames(async () => {
      for (let s = 0; s < 12; s++) {
        const x0 = box.x + 60 + (s % 3) * 200;
        const y0 = box.y + 80 + Math.floor(s / 3) * 60;
        await send('mousePressed', x0, y0, 0.3);
        for (let i = 1; i <= 40; i++) {
          // A cursive-like wave across ~180 px, pressure rising and falling.
          await send(
            'mouseMoved',
            x0 + i * 4.5,
            y0 + 12 * Math.sin(i / 3),
            0.3 + 0.5 * Math.sin((i / 40) * Math.PI),
          );
        }
        await send('mouseReleased', x0 + 180, y0, 0, 0);
      }
    });
    const strokes = Number(
      (await page
        .locator('.page-scroller__page[data-page="0"]')
        .first()
        .getAttribute('data-ink-strokes')) ?? 0,
    );
    if (strokes !== 12) throw new Error(`expected 12 strokes on the page, found ${strokes}`);
    return { ...frames, ...(await ctx.longTasks(since)) };
  },
};
