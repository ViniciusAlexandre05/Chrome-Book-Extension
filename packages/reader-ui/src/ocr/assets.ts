/**
 * The OCR files every host serves next to its page, under `ocr/`. Bundled, never fetched from a
 * CDN (no network at runtime). Copied by `vite-reader-assets.ts` from these packages.
 * Only the SIMD + LSTM engine build ships: every Chrome since 91 (and Android WebView) has WASM
 * SIMD, so the non-SIMD and legacy-engine builds would be dead weight (~10 MB).
 */
export const OCR_ASSET_DIR = 'ocr';

export const OCR_ASSETS = {
  worker: { file: 'worker.min.js', pkg: 'tesseract.js', path: 'dist/worker.min.js' },
  core: {
    file: 'tesseract-core-simd-lstm.js',
    pkg: 'tesseract.js-core',
    path: 'tesseract-core-simd-lstm.js',
  },
  wasm: {
    file: 'tesseract-core-simd-lstm.wasm',
    pkg: 'tesseract.js-core',
    path: 'tesseract-core-simd-lstm.wasm',
  },
  // "best_int": the smaller English model (3 MB gzipped vs 11 MB) and the one that read 98/98
  // labels of the private scan (docs/ocr-feasibility.md).
  lang: {
    file: 'eng.traineddata.gz',
    pkg: '@tesseract.js-data/eng',
    path: '4.0.0_best_int/eng.traineddata.gz',
  },
} as const;

export interface OcrPaths {
  /** Omitted in Node, where tesseract.js uses its own worker and engine. */
  workerPath?: string;
  corePath?: string;
  /** Directory holding `eng.traineddata.gz`, without a trailing slash. */
  langPath: string;
}

/** URLs of the bundled OCR files for a page served from `baseUrl` (e.g. `document.baseURI`). */
export function browserOcrPaths(baseUrl: string): Required<OcrPaths> {
  const dir = new URL(`${OCR_ASSET_DIR}/`, baseUrl).href;
  return {
    workerPath: dir + OCR_ASSETS.worker.file,
    corePath: dir + OCR_ASSETS.core.file,
    langPath: dir.replace(/\/$/, ''),
  };
}
