/**
 * Scanned-book label recovery on the user's private book (skipped without fixtures/private/):
 * blobs in the page image → clean OCR-layer label, else our label OCR → sequence naming. Real
 * text layer, nothing simulated. Only counts and labels are reported, never book content.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LabelOcr } from '../../packages/core/src/index.ts';
import { createTesseractLabelOcr } from '../../packages/reader-ui/src/ocr/tesseract-label-ocr.ts';
import { near, nodeLangPath, recoverLabels } from '../lib/label-pipeline.ts';
import { openPdf, type TextItem } from '../lib/pdf-node.ts';
import type { PrivateFixture } from './types.ts';

const DIR = fileURLToPath(new URL('../../fixtures/private/', import.meta.url));
const fixtures: PrivateFixture[] = existsSync(DIR)
  ? readdirSync(DIR)
      .filter((f) => f.endsWith('.expected.json'))
      .map((f) => JSON.parse(readFileSync(path.join(DIR, f), 'utf8')) as PrivateFixture)
      .filter((fx) => fx.scanned && existsSync(path.join(DIR, fx.file)))
  : [];

/** Most common value among the outer quarter, bucketed to 2 pt (as draft-ground-truth.ts). */
function rightTextEdge(items: TextItem[]): number | null {
  const x1s = items.filter((i) => i.x1 - i.x0 > 150 && i.base > 30).map((i) => i.x1);
  if (x1s.length === 0) return null;
  const sorted = [...x1s].sort((a, b) => a - b);
  const q3 = sorted[Math.floor(0.75 * sorted.length)] ?? 0;
  const counts = new Map<number, number>();
  for (const x of x1s.filter((v) => v >= q3)) {
    const k = Math.round(x / 2) * 2;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

let ocr: LabelOcr;
describe.skipIf(fixtures.length === 0)('private scanned books: label recovery', () => {
  beforeAll(async () => {
    ocr = await createTesseractLabelOcr({ langPath: nodeLangPath() });
  }, 60_000);
  afterAll(async () => {
    await ocr?.terminate();
  });

  for (const fx of fixtures) {
    it(`${fx.fixture}: every label found and named, no extras`, async () => {
      const pdf = await openPdf(path.join(DIR, fx.file));
      try {
        const found = await recoverLabels(pdf, fx.coveredPages, {
          side: 'right',
          textEdge: (_p, items) => rightTextEdge(items),
          ocr,
        });
        const problems: string[] = [];
        for (const e of fx.equations.filter((q) => fx.coveredPages.includes(q.page))) {
          const f = found.find((x) => x.page === e.page && near(x.box, e.labelBox));
          if (!f) problems.push(`p${e.page} (${e.label}) [${e.ocr}]: no blob`);
          else if (f.named?.label !== e.label) {
            problems.push(
              `p${e.page} (${e.label}) [${e.ocr}]: named ${f.named?.label ?? 'nothing'}`,
            );
          }
        }
        for (const f of found) {
          const isLabel = fx.equations.some((e) => e.page === f.page && near(f.box, e.labelBox));
          if (!isLabel && f.named) problems.push(`p${f.page}: non-label named ${f.named.label}`);
        }
        const bySource = { text: 0, garbled: 0, ocr: 0, sequence: 0 };
        for (const f of found) if (f.named) bySource[f.named.source]++;
        console.log(`${fx.fixture}: ${JSON.stringify(bySource)}, ${found.length} blobs`);
        expect(problems).toEqual([]);
      } finally {
        await pdf.close();
      }
    }, 300_000);
  }
});
