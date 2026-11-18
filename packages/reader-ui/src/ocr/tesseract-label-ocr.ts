import { LABEL_OCR_CHARSET, type LabelOcr } from '@reader/core';
import type { OcrPaths } from './assets';

/**
 * Label OCR with tesseract.js (docs/ocr-feasibility.md): ~7 ms per label on a desktop CPU. The
 * engine runs in tesseract's own Web Worker, so the main thread only posts messages (50 ms rule).
 * Loaded lazily: the ~6 MB of WASM and model are only fetched for scanned books.
 */
export async function createTesseractLabelOcr(paths: OcrPaths): Promise<LabelOcr> {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    ...(paths.workerPath ? { workerPath: paths.workerPath } : {}),
    ...(paths.corePath ? { corePath: paths.corePath } : {}),
    langPath: paths.langPath,
    gzip: true,
    // MV3 extension pages forbid blob: workers; load the bundled worker file directly.
    workerBlobURL: false,
    // The model is already local; caching it would copy 3 MB into IndexedDB for nothing.
    cacheMethod: 'none',
  });
  await worker.setParameters({
    tessedit_char_whitelist: LABEL_OCR_CHARSET,
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
  });
  return {
    async recognize(pgm) {
      // tesseract.js passes byte arrays straight to Leptonica, which decodes PGM; its typings
      // just don't list Uint8Array.
      const { data } = await worker.recognize(pgm as unknown as Blob);
      return data.text.replace(/\s+/g, '');
    },
    async terminate() {
      await worker.terminate();
    },
  };
}
