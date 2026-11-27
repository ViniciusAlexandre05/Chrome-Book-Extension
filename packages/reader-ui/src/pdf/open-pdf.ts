import type { OpenedFile, Platform } from '@reader/core';
import type * as PdfJsModule from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import rendererUrl from 'pdfjs-dist/build/pdf.renderer.min.mjs?url';
import { PDFJS_ASSET_DIR } from './pdfjs-assets';

/** Bytes PDF.js asks for at a time. Local `File.slice` is cheap; bigger chunks mean fewer hops. */
const RANGE_CHUNK = 256 * 1024;

type PdfJs = typeof PdfJsModule;
let pdfjsPromise: Promise<PdfJs> | null = null;

/**
 * PDF.js, loaded on first open (keeps the first screen small, §10.2). Parsing runs in its worker,
 * and page painting in its *renderer* worker (OffscreenCanvas): the main thread only draws the
 * finished bitmap, so no render can block it for more than a frame (50 ms rule).
 */
export function loadPdfJs(): Promise<PdfJs> {
  pdfjsPromise ??= import('pdfjs-dist').then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    pdfjs.GlobalWorkerOptions.rendererSrc = rendererUrl;
    return pdfjs;
  });
  return pdfjsPromise;
}

/** Absolute URL of a bundled PDF.js asset directory (fonts, CMaps, WASM decoders). */
function assetDir(name: string): string {
  return new URL(`${PDFJS_ASSET_DIR}/${name}/`, document.baseURI).href;
}

/**
 * Opens a PDF through `Platform.readRange`, so a large local file is read in ranges and never
 * loaded whole into memory (§4 "Lazy file loading").
 */
export async function openPdfDocument(
  file: OpenedFile,
  platform: Platform,
): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs();

  class PlatformRangeTransport extends pdfjs.PDFDataRangeTransport {
    override requestDataRange(begin: number, end: number): void {
      platform.readRange(file, begin, Math.min(end, file.size)).then(
        (chunk) => this.onDataRange(begin, chunk),
        (err: unknown) => {
          // PDF.js has no error path for a range: abort so getDocument/getPage reject instead of
          // waiting forever, and keep the cause for the dev log.
          if (import.meta.env.DEV) console.error('readRange failed', err);
          this.abort();
        },
      );
    }
  }

  const task = pdfjs.getDocument({
    range: new PlatformRangeTransport(file.size, null),
    rangeChunkSize: RANGE_CHUNK,
    // Read only what's needed for the pages being shown; never pull the whole file in.
    disableAutoFetch: true,
    disableStream: true,
    wasmUrl: assetDir('wasm'), // JBIG2/JPX decoders: scanned pages render blank without them
    standardFontDataUrl: assetDir('standard_fonts'),
    // Draw non-embedded standard fonts (Times, Helvetica…) with the bundled ones, not the OS:
    // Android has no Times, and PDF.js then falls back to a generic serif (T2.2.5).
    useSystemFonts: false,
    cMapUrl: assetDir('cmaps'),
  });
  return task.promise;
}
