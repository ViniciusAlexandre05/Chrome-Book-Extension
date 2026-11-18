import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { RenderBackend } from '../render/render-scheduler';

/**
 * Page bitmaps from PDF.js. PDF.js paints in its renderer worker; the main thread only copies the
 * result into an ImageBitmap (50 ms rule). Pages render in their own colors; the theme is a GPU
 * filter at draw time, so cached bitmaps survive theme changes.
 */
export function createPdfRenderBackend(doc: PDFDocumentProxy): RenderBackend {
  return {
    async render(pageIndex, width, signal, clip) {
      signal.throwIfAborted();
      const page = await doc.getPage(pageIndex + 1);
      signal.throwIfAborted();
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      // A staging canvas per render: PDF.js's worker paints it, then it's copied to a bitmap
      // and freed at once. Its pixels count only for the duration of one render.
      const staging = document.createElement('canvas');
      staging.width = Math.max(1, Math.round(clip ? clip.width : viewport.width));
      staging.height = Math.max(1, Math.round(clip ? clip.height : viewport.height));
      try {
        // A clip renders just that rectangle of the page at full scale (high-zoom detail).
        const task = page.render({
          canvas: staging,
          viewport,
          ...(clip ? { transform: [1, 0, 0, 1, -clip.x, -clip.y] } : {}),
        });
        const cancel = () => task.cancel();
        signal.addEventListener('abort', cancel, { once: true });
        try {
          await task.promise;
        } finally {
          signal.removeEventListener('abort', cancel);
        }
        signal.throwIfAborted();
        return await createImageBitmap(staging);
      } finally {
        staging.width = staging.height = 0;
      }
    },
    cleanupPage(pageIndex) {
      // Frees the page's operator list and decoded images in PDF.js (memory budget, §4).
      void doc
        .getPage(pageIndex + 1)
        .then((p) => p.cleanup())
        .catch(() => {});
    },
  };
}
