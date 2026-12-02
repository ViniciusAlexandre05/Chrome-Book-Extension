import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  buildLines,
  snipPixels,
  snipScale,
  textRuns,
  viewportTextItems,
  type Line,
  type Rect,
} from '@reader/core';
import { createPdfRenderBackend } from '../pdf/pdf-render-backend';

/**
 * A snip as a PNG (T2.8.6): just the rectangle is rendered (PDF.js clip), sharp (core
 * `snipScale`), in the page's own colors: themes recolor only what's on screen, so an agent gets
 * the clean page. Encoding is async (`convertToBlob`), off the main thread.
 */
export async function renderSnip(
  doc: PDFDocumentProxy,
  page: number,
  rect: Rect,
  pageSize: { width: number; height: number },
): Promise<Uint8Array<ArrayBuffer>> {
  const scale = snipScale(rect, pageSize.width);
  const width = Math.round(pageSize.width * scale);
  const box = snipPixels(rect, scale, { width, height: Math.round(pageSize.height * scale) });
  const bitmap = await createPdfRenderBackend(doc).render(
    page,
    width,
    new AbortController().signal,
    box,
  );
  // One-off export, freed right after encoding (not a page bitmap: outside the render cache).
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('bitmaprenderer');
  if (!ctx) {
    bitmap.close();
    throw new Error('No bitmap renderer for the snip');
  }
  ctx.transferFromImageBitmap(bitmap);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  canvas.width = canvas.height = 0;
  return new Uint8Array(await blob.arrayBuffer());
}

/** A page's text as lines in page space (copy text, T2.8.5); null when it has none. */
export async function pageLines(doc: PDFDocumentProxy, page: number): Promise<Line[] | null> {
  const proxy = await doc.getPage(page + 1);
  const content = await proxy.getTextContent();
  const raw = content.items.flatMap((it) =>
    'str' in it
      ? [{ str: it.str, transform: it.transform as number[], width: it.width, height: it.height }]
      : [],
  );
  const viewport = proxy.getViewport({ scale: 1 });
  const items = viewportTextItems(raw, { transform: viewport.transform, height: viewport.height });
  const lines = buildLines(textRuns(items, viewport.height));
  return lines.length > 0 ? lines : null;
}
