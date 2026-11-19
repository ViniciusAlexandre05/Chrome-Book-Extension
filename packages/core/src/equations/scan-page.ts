/**
 * Scanned pages for the indexer (PLAN.md §3.2 step 6, T1.2.5b). On a scan the labels are found as
 * ink in the page image (so labels the OCR layer dropped are found too), equation boxes come from
 * the ink, and each label blob carries the text-layer reading at its place; blobs without a clean
 * reading are OCR'd by the caller (`blobCrop`), then the page goes into `BookIndex.addScanPage`.
 */
import type { Rect } from '../model/records.ts';
import { cropGray, encodePgm, upscaleGray, type GrayBitmap } from './bitmap.ts';
import { inkEquationBox, proseRows } from './ink-bbox.ts';
import { findLabelBlobs } from './label-blobs.ts';
import { LABEL_OCR_SCALE } from './label-ocr.ts';
import { estimateTextBlock, LABEL_PATTERN, type LabelSide, type TextBlock } from './labels.ts';
import type { Line } from './lines.ts';

/** What an OCR layer leaves of a label (digits, maybe a dot or a parenthesis). */
const GARBLED = /^\(?\s*\d+(?:\.\d+)?[a-z]?\s*\)?$/;

export interface ScanBlob {
  /** The label's ink box, PDF points. */
  box: Rect;
  /** The equation's ink box. */
  inkBox: Rect;
  /** A clean label in the text layer at the blob, e.g. `(4.43)`. */
  text: string | null;
  /** A garbled text-layer reading at the blob, e.g. `243`. */
  garbled: string | null;
  /** Our OCR of the blob crop (filled in by the caller when `text` is null). */
  ocr: string | null;
}

/** Text-layer segments at a label blob (OCR boxes sit up to ~10 pt off the ink), joined. */
export function textAtBlob(lines: readonly Line[], box: Rect): string {
  const pad = 8;
  const parts: { x: number; text: string }[] = [];
  for (const l of lines) {
    if (l.base < box[1] - 4 || l.base - l.height > box[3] + 4) continue;
    for (const s of l.segments) {
      if (s.x1 > box[0] - pad && s.x0 < box[2] + pad) parts.push({ x: s.x0, text: s.text });
    }
  }
  return parts
    .sort((a, b) => a.x - b.x)
    .map((p) => p.text)
    .join('')
    .replace(/\s+/g, '');
}

/**
 * Label blobs and equation ink boxes of a scanned page, with the text layer's reading at each.
 * Null when the page has no text block (blank, figure-only, cover).
 */
export function prepareScanPage(
  img: GrayBitmap,
  lines: readonly Line[],
  opts: { scale: number; side: LabelSide },
): { blobs: ScanBlob[]; block: TextBlock } | null {
  const block = estimateTextBlock(lines);
  if (!block) return null;
  const textEdge = opts.side === 'right' ? block.right : block.left;
  const boxes = findLabelBlobs(img, { scale: opts.scale, side: opts.side, textEdge });
  const prose = proseRows(lines, block, opts.scale);
  const blobs = boxes.map((box): ScanBlob => {
    const others = boxes.filter((b) => b !== box);
    const inkBox = inkEquationBox(img, box, block, prose, others, { scale: opts.scale });
    const read = textAtBlob(lines, box);
    const clean = LABEL_PATTERN.test(read) ? read : null;
    const garbled = !clean && GARBLED.test(read) ? read : null;
    return { box, inkBox, text: clean, garbled, ocr: null };
  });
  return { blobs, block };
}

/** The blob's crop as PGM at the OCR scale, ready for `LabelOcr.recognize`. */
export function blobCrop(img: GrayBitmap, box: Rect, scale: number): Uint8Array {
  const pad = 3;
  const crop = cropGray(img, [
    (box[0] - pad) * scale,
    (box[1] - pad) * scale,
    (box[2] + pad) * scale,
    (box[3] + pad) * scale,
  ]);
  const factor = Math.max(1, Math.round(LABEL_OCR_SCALE / scale));
  return encodePgm(upscaleGray(crop, factor));
}
