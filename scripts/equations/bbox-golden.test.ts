/**
 * Equation box golden tests (T1.2.3): synthetic boxes within 4 pt of the ground truth; on the
 * private scan, the share of boxes with IoU >= 0.8 against the hand-reviewed ink boxes.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildLines,
  detectLabels,
  equationBox,
  estimateTextBlock,
  inkEquationBox,
  lineOfLabel,
  proseRows,
  textRuns,
  type Line,
  type Rect,
} from '../../packages/core/src/index.ts';
import type { ExpectedFixture } from '../fixtures/types.ts';
import type { PrivateFixture } from '../private-fixtures/types.ts';
import { openPdf, type NodePdf } from '../lib/pdf-node.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYNTHETIC = [
  'right-labels',
  'left-labels',
  'references',
  'exercises-duplicates',
  'long-book',
];

/** Every detected label on `pages` with its equation box. */
async function boxes(pdf: NodePdf, pages: readonly number[]) {
  const texts: { page: number; lines: Line[] }[] = [];
  for (const page of pages) {
    const { items, height } = await pdf.items(page);
    texts.push({ page, lines: buildLines(textRuns(items, height)) });
  }
  const { labels } = detectLabels(texts);
  const out: { label: string; page: number; bbox: Rect }[] = [];
  for (const { page, lines } of texts) {
    const block = estimateTextBlock(lines);
    const own = labels.filter((l) => l.page === page);
    if (!block) continue;
    const labelLines = new Set(own.map((l) => lineOfLabel(lines, l.labelBox)));
    for (const l of own) {
      const li = lineOfLabel(lines, l.labelBox);
      const bbox = li < 0 ? l.labelBox : equationBox(lines, li, l.labelBox, block, labelLines);
      out.push({ label: l.label, page, bbox });
    }
  }
  return out;
}

function iou(a: Rect, b: Rect): number {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const area = (r: Rect) => (r[2] - r[0]) * (r[3] - r[1]);
  return inter / (area(a) + area(b) - inter || 1);
}

describe.each(SYNTHETIC)('equation boxes: %s', (name) => {
  it('every box within 4 pt of the ground truth', async () => {
    const truth = JSON.parse(
      readFileSync(path.join(root, `fixtures/synthetic/${name}.expected.json`), 'utf8'),
    ) as ExpectedFixture;
    const pdf = await openPdf(path.join(root, `fixtures/synthetic/${name}.pdf`));
    try {
      const found = await boxes(
        pdf,
        Array.from({ length: truth.pageCount }, (_, p) => p),
      );
      expect(found).toHaveLength(truth.equations.length);
      const bad = found.flatMap((f) => {
        const e = truth.equations.find((q) => q.page === f.page && q.label === f.label);
        if (!e) return [`${f.label}: not expected`];
        const err = f.bbox.map((v, i) => Math.abs(v - (e.bbox[i] ?? 0)));
        return Math.max(...err) > 4
          ? [`p${f.page} (${f.label}) off by ${err.map((v) => v.toFixed(1)).join(',')}`]
          : [];
      });
      expect(bad).toEqual([]);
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

describe.skipIf(privates.length === 0)('equation boxes: private scanned books', () => {
  for (const fx of privates) {
    it(`${fx.fixture}: IoU against the reviewed ink boxes (reported)`, async () => {
      const pdf = await openPdf(path.join(DIR, fx.file));
      try {
        const found = await boxes(pdf, fx.coveredPages);
        const scores = found.flatMap((f) => {
          const e = fx.equations.find((q) => q.page === f.page && q.label === f.label);
          return e ? [iou(f.bbox, e.bbox as Rect)] : [];
        });
        const good = scores.filter((s) => s >= 0.8).length;
        console.log(`${fx.fixture}: ${good}/${scores.length} boxes with IoU >= 0.8 (text only)`);
        expect(scores.length).toBeGreaterThan(80);
      } finally {
        await pdf.close();
      }
    }, 180_000);
  }
});

describe.skipIf(privates.length === 0)('equation boxes from ink: private scanned books', () => {
  for (const fx of privates) {
    it(`${fx.fixture}: at least 90% of boxes with IoU >= 0.8 (T1.2.5 target)`, async () => {
      const SCALE = 2;
      const pdf = await openPdf(path.join(DIR, fx.file));
      try {
        const scores: number[] = [];
        for (const page of fx.coveredPages) {
          const own = fx.equations.filter((e) => e.page === page);
          if (own.length === 0) continue;
          const { items, height } = await pdf.items(page);
          const lines = buildLines(textRuns(items, height));
          const block = estimateTextBlock(lines);
          if (!block) continue;
          const img = await pdf.render(page, SCALE);
          const prose = proseRows(lines, block, SCALE);
          for (const e of own) {
            const others = own.filter((o) => o !== e).map((o) => o.labelBox as Rect);
            const box = inkEquationBox(img, e.labelBox as Rect, block, prose, others, {
              scale: SCALE,
            });
            scores.push(iou(box, e.bbox as Rect));
          }
        }
        const good = scores.filter((s) => s >= 0.8).length;
        console.log(`${fx.fixture}: ${good}/${scores.length} ink boxes with IoU >= 0.8`);
        expect(good / scores.length).toBeGreaterThanOrEqual(0.9);
      } finally {
        await pdf.close();
      }
    }, 180_000);
  }
});
