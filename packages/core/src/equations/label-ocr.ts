/**
 * OCR of single equation-label crops (scanned books only). Implemented in reader-ui with a
 * WASM engine running in its own worker; core only defines the contract so detection logic
 * stays pure and testable.
 */
export interface LabelOcr {
  /** Raw text read from one label crop, given as binary PGM bytes (`encodePgm`). */
  recognize(pgm: Uint8Array): Promise<string>;
  /** Frees the worker and its WASM memory (call when the book closes). */
  terminate(): Promise<void>;
}

/** Characters a label can contain. Restricting OCR to them is what makes it reliable. */
export const LABEL_OCR_CHARSET = '()0123456789.';

/** Device px per point for OCR crops: small labels read reliably from 4 px/pt up. */
export const LABEL_OCR_SCALE = 4;
