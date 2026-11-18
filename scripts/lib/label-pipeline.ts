/**
 * The scanned-book label recovery chain, as the indexer (T1.2.2/T1.2.5) will run it, for golden
 * tests in Node: blobs in the page image → clean text-layer label at the blob, else OCR of the
 * blob → `nameLabels` across the pages in reading order.
 */
import {
  LABEL_OCR_SCALE,
  cropGray,
  encodePgm,
  findLabelBlobs,
  nameLabels,
  upscaleGray,
  type LabelEvidence,
  type LabelOcr,
  type NamedLabel,
  type Rect,
} from '../../packages/core/src/index.ts';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OCR_ASSETS } from '../../packages/reader-ui/src/ocr/assets.ts';
import type { NodePdf, TextItem } from './pdf-node.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const BLOB_SCALE = 2;

export interface RecoveredLabel {
  page: number;
  box: Rect;
  text: string | null;
  ocr: string | null;
  named: NamedLabel | null;
}

/** Text-layer items overlapping a blob, left to right, joined (labels are often split runs). */
export function textAt(items: TextItem[], box: Rect): string {
  return items
    .filter(
      (i) =>
        i.base >= box[1] - 2 &&
        i.base - i.h * 0.8 <= box[3] + 2 &&
        i.x1 > box[0] - 2 &&
        i.x0 < box[2] + 2,
    )
    .sort((a, b) => a.x0 - b.x0)
    .map((i) => i.str)
    .join('');
}

export async function recoverLabels(
  pdf: NodePdf,
  pages: readonly number[],
  opts: {
    side: 'left' | 'right';
    textEdge: (page: number, items: TextItem[]) => number | null;
    ocr: LabelOcr;
    /** Drop the text-layer evidence for this blob (simulates a garbled scan layer). */
    hideText?: (index: number, text: string) => boolean;
  },
): Promise<RecoveredLabel[]> {
  const found: Omit<RecoveredLabel, 'named'>[] = [];
  for (const p of pages) {
    const items = await pdf.text(p);
    const edge = opts.textEdge(p, items);
    if (edge === null) continue;
    const img = await pdf.render(p, BLOB_SCALE);
    for (const box of findLabelBlobs(img, { scale: BLOB_SCALE, side: opts.side, textEdge: edge })) {
      const raw = textAt(items, box);
      const clean = /^\(.*\)$/.test(raw) && !opts.hideText?.(found.length, raw);
      let ocr: string | null = null;
      if (!clean) {
        // OCR only where the text layer has no clean label (most labels never need it).
        const pad = 3;
        const crop = cropGray(img, [
          (box[0] - pad) * BLOB_SCALE,
          (box[1] - pad) * BLOB_SCALE,
          (box[2] + pad) * BLOB_SCALE,
          (box[3] + pad) * BLOB_SCALE,
        ]);
        ocr = await opts.ocr.recognize(encodePgm(upscaleGray(crop, LABEL_OCR_SCALE / BLOB_SCALE)));
      }
      found.push({ page: p, box, text: clean ? raw : null, ocr });
    }
  }
  const evidence: LabelEvidence[] = found.map((f) => ({ text: f.text, ocr: f.ocr }));
  const named = nameLabels(evidence);
  return found.map((f, i) => ({ ...f, named: named[i] ?? null }));
}

/** Same spot on the page, within `tol` points (centers). */
export const near = (a: Rect, b: Rect, tol = 3) =>
  Math.abs((a[0] + a[2]) / 2 - (b[0] + b[2]) / 2) <= tol &&
  Math.abs((a[1] + a[3]) / 2 - (b[1] + b[3]) / 2) <= tol;

/** Directory of the shipped English model, as the hosts load it (never tesseract's CDN). */
export function nodeLangPath(): string {
  const reqUi = createRequire(path.join(repoRoot, 'packages/reader-ui/package.json'));
  const pkg = path.dirname(reqUi.resolve(`${OCR_ASSETS.lang.pkg}/package.json`));
  return path.dirname(path.join(pkg, OCR_ASSETS.lang.path));
}
