/**
 * PDF.js data files every host serves under `pdfjs/` (copied by `vite-reader-assets.ts`):
 * WASM image decoders (JBIG2/JPX scans), the standard 14 fonts, and CMaps for CJK text.
 * The worker scripts themselves are bundled by Vite via `?url` imports.
 */
export const PDFJS_ASSET_DIR = 'pdfjs';

/** Directories copied from the `pdfjs-dist` package, as-is. */
export const PDFJS_ASSET_DIRS = ['wasm', 'standard_fonts', 'cmaps'] as const;
