/**
 * PDF.js in Node for tests and tooling: page bitmaps (grayscale, no theme colors) and text items
 * in top-left page space. Uses the canvas PDF.js brings for Node (@napi-rs/canvas).
 */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  grayFromRgba,
  type GrayBitmap,
  type PdfJsTextItem,
} from '../../packages/core/src/index.ts';

interface NodeCanvasFactory {
  create(
    w: number,
    h: number,
  ): {
    canvas: unknown;
    context: {
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    };
  };
}

export interface TextItem {
  str: string;
  x0: number;
  x1: number;
  /** Baseline y, top-left origin. */
  base: number;
  h: number;
}

export interface NodePdf {
  doc: PDFDocumentProxy;
  render(page: number, scale: number): Promise<GrayBitmap>;
  text(page: number): Promise<TextItem[]>;
  /** Raw PDF.js text items and the page height (for core's `textRuns`). */
  items(page: number): Promise<{ items: PdfJsTextItem[]; height: number }>;
  close(): Promise<void>;
}

const pdfjsDir =
  path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')) + '/';

export async function openPdf(file: string): Promise<NodePdf> {
  const task = getDocument({
    data: new Uint8Array(await readFile(file)),
    verbosity: 0,
    wasmUrl: pdfjsDir + 'wasm/', // JBIG2/JPX scans need PDF.js's WASM decoders
    standardFontDataUrl: pdfjsDir + 'standard_fonts/',
  });
  const doc = await task.promise;
  const factory = (doc as unknown as { canvasFactory: NodeCanvasFactory }).canvasFactory;
  return {
    doc,
    async render(p, scale) {
      const page = await doc.getPage(p + 1);
      const viewport = page.getViewport({ scale });
      const { canvas, context } = factory.create(viewport.width, viewport.height);
      await page.render({ canvasContext: context as never, canvas: canvas as never, viewport })
        .promise;
      const { data } = context.getImageData(0, 0, viewport.width, viewport.height);
      page.cleanup();
      return grayFromRgba(data, viewport.width, viewport.height);
    },
    async text(p) {
      const page = await doc.getPage(p + 1);
      const H = page.view[3] ?? 0;
      const { items } = await page.getTextContent();
      return items.flatMap((it) =>
        'str' in it && it.str.trim()
          ? [
              {
                str: it.str.trim(),
                x0: it.transform[4] as number,
                x1: (it.transform[4] as number) + it.width,
                base: H - (it.transform[5] as number),
                h: it.height,
              },
            ]
          : [],
      );
    },
    async items(p) {
      const page = await doc.getPage(p + 1);
      const { items } = await page.getTextContent();
      return {
        items: items.flatMap((it) =>
          'str' in it
            ? [
                {
                  str: it.str,
                  transform: it.transform as number[],
                  width: it.width,
                  height: it.height,
                },
              ]
            : [],
        ),
        height: page.view[3] ?? 0,
      };
    },
    close: () => task.destroy(),
  };
}
