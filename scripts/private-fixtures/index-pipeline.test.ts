/**
 * T1.2.5 acceptance on the user's scanned book (skipped without fixtures/private/): the indexer's
 * scanned-page path (blobs + text-layer readings + label OCR + ink boxes → BookIndex) must reach
 * >= 95% label recall over ALL labels (including those missing from the OCR layer) and >= 90% of
 * equation boxes with IoU >= 0.8, with no false positives on the covered pages.
 * Runs the same core functions as the indexer worker, with the shipped OCR engine and model.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BookIndex,
  blobCrop,
  buildLines,
  prepareScanPage,
  textRuns,
  type LabelOcr,
  type Rect,
} from '../../packages/core/src/index.ts';
import { createTesseractLabelOcr } from '../../packages/reader-ui/src/ocr/tesseract-label-ocr.ts';
import { nodeLangPath } from '../lib/label-pipeline.ts';
import { openPdf } from '../lib/pdf-node.ts';
import type { PrivateFixture } from './types.ts';

const DIR = fileURLToPath(new URL('../../fixtures/private/', import.meta.url));
const fixtures: PrivateFixture[] = existsSync(DIR)
  ? readdirSync(DIR)
      .filter((f) => f.endsWith('.expected.json'))
      .map((f) => JSON.parse(readFileSync(path.join(DIR, f), 'utf8')) as PrivateFixture)
      .filter((fx) => fx.scanned && existsSync(path.join(DIR, fx.file)))
  : [];

function iou(a: Rect, b: Rect): number {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const area = (r: Rect) => (r[2] - r[0]) * (r[3] - r[1]);
  return inter / (area(a) + area(b) - inter || 1);
}

const SCALE = 2;
let ocr: LabelOcr;

describe.skipIf(fixtures.length === 0)('indexer on private scanned books (T1.2.5)', () => {
  beforeAll(async () => {
    ocr = await createTesseractLabelOcr({ langPath: nodeLangPath() });
  }, 60_000);
  afterAll(async () => {
    await ocr?.terminate();
  });

  for (const fx of fixtures) {
    it(`${fx.fixture}: recall >= 95%, boxes IoU >= 0.8 for >= 90%, no false positives`, async () => {
      const pdf = await openPdf(path.join(DIR, fx.file));
      try {
        const index = new BookIndex();
        let ocrRuns = 0;
        for (const page of fx.coveredPages) {
          const { items, height } = await pdf.items(page);
          const lines = buildLines(textRuns(items, height));
          const img = await pdf.render(page, SCALE);
          const prepared = prepareScanPage(img, lines, { scale: SCALE, side: index.currentSide() });
          const blobs = prepared?.blobs ?? [];
          for (const b of blobs) {
            if (b.text) continue;
            b.ocr = await ocr.recognize(blobCrop(img, b.box, SCALE));
            ocrRuns++;
          }
          index.addScanPage(page, lines, blobs);
        }
        const { entries } = index.snapshot();
        const truth = fx.equations.filter((e) => fx.coveredPages.includes(e.page));
        const found = truth.filter((e) =>
          entries.some((x) => x.page === e.page && x.label === e.label),
        );
        const extras = entries.filter(
          (x) => !truth.some((e) => e.page === x.page && e.label === x.label),
        );
        const good = truth.filter((e) => {
          const x = entries.find((y) => y.page === e.page && y.label === e.label);
          return x && iou(x.bbox, e.bbox as Rect) >= 0.8;
        });
        console.log(
          `${fx.fixture}: recall ${found.length}/${truth.length}, boxes ${good.length}/${truth.length}, ` +
            `extras ${extras.length}, OCR runs ${ocrRuns}`,
        );
        expect(found.length / truth.length).toBeGreaterThanOrEqual(0.95);
        expect(good.length / truth.length).toBeGreaterThanOrEqual(0.9);
        expect(extras.map((x) => `p${x.page} ${x.label}`)).toEqual([]);
      } finally {
        await pdf.close();
      }
    }, 300_000);
  }
});
