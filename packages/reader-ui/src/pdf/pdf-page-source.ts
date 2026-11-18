import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PageSource } from '../viewer/page-scroller';

/** Pages rendering at once: enough to overlap I/O, few enough to keep the visible ones first. */
const CONCURRENCY = 2;

const abortError = () => new DOMException('Render cancelled', 'AbortError');

/**
 * Page bitmaps straight from PDF.js (T1.1.3). PDF.js paints in its renderer worker; the main
 * thread only copies the result into an ImageBitmap. Requests run in arrival order (the scroller
 * asks for visible pages first) and are dropped when their page scrolls away.
 * T1.1.4 replaces this with the priority scheduler and the memory-budgeted cache.
 */
export function createPdfPageSource(doc: PDFDocumentProxy): PageSource {
  let running = 0;
  const waiting: (() => void)[] = [];

  const acquire = (signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      if (running < CONCURRENCY) {
        running++;
        resolve();
        return;
      }
      const start = () => {
        signal.removeEventListener('abort', onAbort);
        running++;
        resolve();
      };
      const onAbort = () => {
        const i = waiting.indexOf(start);
        if (i >= 0) waiting.splice(i, 1);
        reject(abortError());
      };
      waiting.push(start);
      signal.addEventListener('abort', onAbort, { once: true });
    });

  const releaseSlot = () => {
    running--;
    waiting.shift()?.();
  };

  return {
    async render(pageIndex, deviceWidth, signal) {
      await acquire(signal);
      try {
        signal.throwIfAborted();
        const page = await doc.getPage(pageIndex + 1);
        signal.throwIfAborted();
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: deviceWidth / base.width });
        const staging = document.createElement('canvas');
        staging.width = Math.max(1, Math.floor(viewport.width));
        staging.height = Math.max(1, Math.floor(viewport.height));
        const task = page.render({ canvas: staging, viewport });
        const cancel = () => task.cancel();
        signal.addEventListener('abort', cancel, { once: true });
        try {
          await task.promise;
        } finally {
          signal.removeEventListener('abort', cancel);
        }
        signal.throwIfAborted();
        const bitmap = await createImageBitmap(staging);
        staging.width = staging.height = 0; // free the staging backing store now
        return bitmap;
      } finally {
        releaseSlot();
      }
    },
    release(_page, bitmap) {
      bitmap.close();
    },
  };
}
