/**
 * Golden test for scanned-book label recovery on the committed synthetic fixtures, with the
 * shipped OCR engine and model. Every other numeric label's text-layer evidence is hidden, as if
 * the scan's OCR layer had garbled it, so OCR and naming do real work. The private-book version
 * is scripts/private-fixtures/label-pipeline.test.ts.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LabelOcr } from '../packages/core/src/index.ts';
import { createTesseractLabelOcr } from '../packages/reader-ui/src/ocr/tesseract-label-ocr.ts';
import type { ExpectedFixture } from './fixtures/types.ts';
import { near, nodeLangPath, recoverLabels } from './lib/label-pipeline.ts';
import { openPdf } from './lib/pdf-node.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = [
  'right-labels',
  'left-labels',
  'distractors',
  'exercises-duplicates',
  'references',
];

let ocr: LabelOcr;
beforeAll(async () => {
  ocr = await createTesseractLabelOcr({ langPath: nodeLangPath() });
}, 60_000);
afterAll(async () => {
  await ocr?.terminate();
});

describe.each(FIXTURES)('label recovery: %s', (name) => {
  it('names every label correctly and nothing else', async () => {
    const truth = JSON.parse(
      await readFile(path.join(root, `fixtures/synthetic/${name}.expected.json`), 'utf8'),
    ) as ExpectedFixture;
    const side = truth.equations.some((e) => e.side === 'left') ? 'left' : 'right';
    const pdf = await openPdf(path.join(root, `fixtures/synthetic/${name}.pdf`));
    try {
      const pages = Array.from({ length: truth.pageCount }, (_, p) => p);
      const found = await recoverLabels(pdf, pages, {
        side,
        textEdge: () => (side === 'right' ? truth.textBlock[2] : truth.textBlock[0]),
        ocr,
        // Hide every other *numeric* label; letter labels (4.3a, A.1) stay readable from text,
        // since the OCR charset is digits only.
        hideText: (i, text) => i % 2 === 1 && /^\(\d+\.\d+\)$/.test(text),
      });
      const problems: string[] = [];
      for (const e of truth.equations) {
        const f = found.find((x) => x.page === e.page && near(x.box, e.labelBox));
        if (!f) problems.push(`p${e.page} (${e.label}): no blob`);
        else if (f.named?.label !== e.label) {
          problems.push(
            `p${e.page} (${e.label}): named ${f.named?.label ?? 'nothing'} (ocr "${f.ocr}")`,
          );
        }
      }
      for (const f of found) {
        const isLabel = truth.equations.some((e) => e.page === f.page && near(f.box, e.labelBox));
        if (!isLabel && f.named) {
          problems.push(`p${f.page}: non-label named ${f.named.label} (ocr "${f.ocr}")`);
        }
      }
      expect(problems).toEqual([]);
      // OCR really ran (hidden labels), and found every hidden one by itself or via the sequence.
      if (truth.equations.length > 1) {
        expect(found.filter((f) => f.named?.source === 'ocr').length).toBeGreaterThan(0);
      }
    } finally {
      await pdf.close();
    }
  }, 120_000);
});
