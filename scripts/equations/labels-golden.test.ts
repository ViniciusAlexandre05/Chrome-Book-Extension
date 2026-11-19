/**
 * Label detector golden tests (T1.2.2) on PDF.js text: every expected label found at its place,
 * nothing else (distractors, years, figure numbers). Private scanned book when present: every
 * OCR-clean label found, garbled ones recovered, no false positives on the covered pages.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildLines,
  detectLabels,
  textRuns,
  type PageText,
} from '../../packages/core/src/index.ts';
import type { ExpectedFixture } from '../fixtures/types.ts';
import type { PrivateFixture } from '../private-fixtures/types.ts';
import { openPdf, type NodePdf } from '../lib/pdf-node.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYNTHETIC = [
  'right-labels',
  'left-labels',
  'references',
  'distractors',
  'exercises-duplicates',
  'long-book',
];

async function pageTexts(pdf: NodePdf, pages: readonly number[]): Promise<PageText[]> {
  const out: PageText[] = [];
  for (const page of pages) {
    const { items, height } = await pdf.items(page);
    out.push({ page, lines: buildLines(textRuns(items, height)) });
  }
  return out;
}

describe.each(SYNTHETIC)('labels: %s', (name) => {
  it('finds exactly the expected labels, at their places', async () => {
    const truth = JSON.parse(
      readFileSync(path.join(root, `fixtures/synthetic/${name}.expected.json`), 'utf8'),
    ) as ExpectedFixture;
    const pdf = await openPdf(path.join(root, `fixtures/synthetic/${name}.pdf`));
    try {
      const pages = Array.from({ length: truth.pageCount }, (_, p) => p);
      const { labels } = detectLabels(await pageTexts(pdf, pages));
      const key = (page: number, label: string) => `${page}:${label}`;
      expect(labels.map((l) => key(l.page, l.label)).sort()).toEqual(
        truth.equations.map((e) => key(e.page, e.label)).sort(),
      );
      for (const l of labels) {
        const e = truth.equations.find((q) => q.page === l.page && q.label === l.label)!;
        expect(Math.abs(l.labelBox[0] - e.labelBox[0]), `${l.label} x0`).toBeLessThan(2);
        expect(Math.abs(l.labelBox[2] - e.labelBox[2]), `${l.label} x1`).toBeLessThan(2);
        expect(l.side).toBe(e.side);
        expect(l.source).toBe('text');
      }
    } finally {
      await pdf.close();
    }
  }, 180_000);
});

const DIR = path.join(root, 'fixtures/private');
const privates: PrivateFixture[] = existsSync(DIR)
  ? readdirSync(DIR)
      .filter((f) => f.endsWith('.expected.json'))
      .map((f) => JSON.parse(readFileSync(path.join(DIR, f), 'utf8')) as PrivateFixture)
      .filter((fx) => existsSync(path.join(DIR, fx.file)))
  : [];

describe.skipIf(privates.length === 0)('labels: private scanned books', () => {
  for (const fx of privates) {
    it(`${fx.fixture}: clean found, garbled recovered, no false positives`, async () => {
      const pdf = await openPdf(path.join(DIR, fx.file));
      try {
        const { labels, style } = detectLabels(await pageTexts(pdf, fx.coveredPages));
        expect(style?.side).toBe('right');
        const found = new Map(labels.map((l) => [`${l.page}:${l.label}`, l]));
        const problems: string[] = [];
        for (const e of fx.equations.filter((q) => fx.coveredPages.includes(q.page))) {
          const hit = found.get(`${e.page}:${e.label}`);
          if (e.ocr !== 'missing' && !hit) problems.push(`missed ${e.label} [${e.ocr}]`);
          if (hit) found.delete(`${e.page}:${e.label}`);
        }
        for (const extra of found.values())
          problems.push(`false positive ${extra.label} p${extra.page}`);
        expect(problems).toEqual([]);
        const garbled = labels.filter((l) => l.source === 'garbled').length;
        console.log(
          `${fx.fixture}: ${labels.length} labels from text (${garbled} recovered from garbled OCR)`,
        );
      } finally {
        await pdf.close();
      }
    }, 180_000);
  }
});
