/**
 * Ground truth for private (user-supplied, never committed) books, stored next to the PDF as
 * `fixtures/private/<name>.expected.json`. Same coordinate space as the synthetic fixtures:
 * PDF points, top-left origin, 0-based pages.
 */

type Box = [x0: number, y0: number, x1: number, y1: number];

/** How the label survived the book's OCR text layer (scans only; digital books are all `clean`). */
export type OcrQuality = 'clean' | 'garbled' | 'missing';

export interface PrivateEquation {
  label: string;
  page: number;
  side: 'left' | 'right';
  labelBox: Box;
  /** Equation lines plus label. Hand-checked; compare with `tolerance.bbox`. */
  bbox: Box;
  ocr: OcrQuality;
  /** What the OCR layer actually holds at the label, e.g. `243` for `(2.43)`. */
  ocrText: string;
  chapter: string;
  /** Why a box was hand-fixed, or anything unusual about this equation. */
  note?: string;
}

export interface PrivateFixture {
  fixture: string;
  /** File name inside fixtures/private/. */
  file: string;
  /** SHA-256 of the PDF, so a different edition or scan is detected instead of silently failing. */
  sha256: string;
  coordinateSystem: 'pdf-points-top-left';
  scanned: boolean;
  pageCount: number;
  /**
   * Pages whose equations are listed *completely*, so detector precision can be measured there:
   * a detection on these pages that isn't listed is a false positive.
   */
  coveredPages: number[];
  tolerance: { bbox: number; labelBox: number };
  /** How the file was produced and reviewed. */
  review: string;
  equations: PrivateEquation[];
}
