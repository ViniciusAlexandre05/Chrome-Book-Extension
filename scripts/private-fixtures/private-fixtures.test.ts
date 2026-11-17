import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PrivateFixture } from './types.ts';

/**
 * Checks the hand-reviewed ground truth of private books against the PDFs themselves.
 * Private books are never committed, so everything here is skipped when they're absent (CI).
 */
const DIR = fileURLToPath(new URL('../../fixtures/private/', import.meta.url));

const fixtures: { path: string; data: PrivateFixture }[] = existsSync(DIR)
  ? readdirSync(DIR)
      .filter((f) => f.endsWith('.expected.json'))
      .map((f) => ({
        path: path.join(DIR, f),
        data: JSON.parse(readFileSync(path.join(DIR, f), 'utf8')) as PrivateFixture,
      }))
  : [];

type Box = [number, number, number, number];
const inside = (a: Box, b: Box, tol: number) =>
  a[0] >= b[0] - tol && a[1] >= b[1] - tol && a[2] <= b[2] + tol && a[3] <= b[3] + tol;

describe.skipIf(fixtures.length === 0)(
  'private fixtures (skipped without fixtures/private/)',
  () => {
    for (const { data: fx } of fixtures) {
      const pdfPath = path.join(DIR, fx.file);

      describe.skipIf(!existsSync(pdfPath))(fx.fixture, () => {
        it('is the same PDF the ground truth was made from', () => {
          const sha = createHash('sha256').update(readFileSync(pdfPath)).digest('hex');
          expect(sha).toBe(fx.sha256);
        });

        it('has at least 40 equations, each self-consistent', () => {
          expect(fx.equations.length).toBeGreaterThanOrEqual(40);
          const covered = new Set(fx.coveredPages);
          for (const q of fx.equations) {
            expect(covered.has(q.page), q.label).toBe(true);
            expect(inside(q.labelBox, q.bbox, 0.5), q.label).toBe(true);
            expect(q.bbox[2] - q.bbox[0], q.label).toBeGreaterThan(q.labelBox[2] - q.labelBox[0]);
          }
          const labels = fx.equations.map((q) => `${q.chapter}/${q.label}`);
          expect(new Set(labels).size).toBe(labels.length);
        });

        it('lists every equation on its covered pages (numbering has no gaps)', () => {
          const byChapter = new Map<string, number[]>();
          const ordered = [...fx.equations].sort(
            (a, b) => a.page - b.page || a.labelBox[1] - b.labelBox[1],
          );
          for (const q of ordered) {
            const n = Number(/\.(\d+)/.exec(q.label)?.[1]);
            byChapter.set(q.chapter, [...(byChapter.get(q.chapter) ?? []), n]);
          }
          for (const [chapter, nums] of byChapter) {
            const first = nums[0] ?? 0;
            expect(nums, `chapter ${chapter}`).toEqual(nums.map((_, i) => first + i));
          }
        });

        it('records what the OCR layer really holds at each label', async () => {
          const task = getDocument({
            data: new Uint8Array(readFileSync(pdfPath)),
            verbosity: 0,
          });
          const doc = await task.promise;
          try {
            expect(doc.numPages).toBe(fx.pageCount);
            for (const page of [...new Set(fx.equations.map((q) => q.page))]) {
              const p = await doc.getPage(page + 1);
              const H = p.view[3] ?? 0;
              const items = (await p.getTextContent()).items.flatMap((it) =>
                'str' in it && it.str.trim()
                  ? [
                      {
                        str: it.str.trim(),
                        x0: it.transform[4] as number,
                        x1: (it.transform[4] as number) + it.width,
                        base: H - (it.transform[5] as number),
                        h: it.height,
                      },
                    ]
                  : [],
              );
              for (const q of fx.equations.filter((e) => e.page === page)) {
                const [x0, y0, x1, y1] = q.labelBox;
                const text = items
                  .filter(
                    (i) =>
                      i.base >= y0 - 2 &&
                      i.base - i.h * 0.8 <= y1 + 2 &&
                      i.x1 > x0 - 2 &&
                      i.x0 < x1 + 2,
                  )
                  .sort((a, b) => a.x0 - b.x0)
                  .map((i) => i.str)
                  .join('');
                expect(text, q.label).toBe(q.ocrText);
                if (q.ocr === 'clean') expect(text).toBe(`(${q.label})`);
                if (q.ocr === 'garbled')
                  expect(text !== '' && text !== `(${q.label})`, q.label).toBe(true);
                if (q.ocr === 'missing') expect(text, q.label).toBe('');
              }
            }
          } finally {
            await task.destroy();
          }
        }, 60_000);
      });
    }
  },
);
