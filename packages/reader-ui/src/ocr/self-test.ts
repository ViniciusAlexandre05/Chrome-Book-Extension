import { encodePgm, grayFromRgba } from '@reader/core';
import { browserOcrPaths } from './assets';
import { createTesseractLabelOcr } from './tesseract-label-ocr';

export type OcrSelfTest = (
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
) => Promise<string>;

declare global {
  interface Window {
    __readerOcrSelfTest?: OcrSelfTest;
  }
}

/**
 * Exposes `window.__readerOcrSelfTest` so e2e can prove the bundled OCR assets load and run in
 * each host (MV3 CSP, worker and WASM paths). Hosts install it only with `?selftest` in the URL.
 */
export function installOcrSelfTest(): void {
  window.__readerOcrSelfTest = async (rgba, width, height) => {
    const ocr = await createTesseractLabelOcr(browserOcrPaths(document.baseURI));
    try {
      return await ocr.recognize(encodePgm(grayFromRgba(rgba, width, height)));
    } finally {
      await ocr.terminate();
    }
  };
}
