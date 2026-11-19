/**
 * Line builder golden tests (T1.2.1) on text extracted by PDF.js: synthetic fixtures (always) and
 * the private scanned book (when present). Every label must come out as one segment that is
 * exactly `(label)`, at its ground-truth position, on the expected side of its line.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildLines, textRuns, type Line } from '../../packages/core/src/index.ts';
import type { ExpectedFixture } from '../fixtures/types.ts';
import type { PrivateFixture } from '../private-fixtures/types.ts';
import { openPdf } from '../lib/pdf-node.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYNTHETIC = [
  'right-labels',
  'left-labels',
  'references',
  'distractors',
  'exercises-duplicates',
];

type Box = readonly [number, number, number, number];

/**
 * The segment holding `(label)` near `box`, and its index in the line. `center`: compare the
 * segment's center with the box instead of its edges (scans: OCR text boxes sit up to ~10 pt off
 * the ink the ground truth was measured from).
 */
function findLabel(lines: Line[], label: string, box: Box, tol: number, center = false) {
  for (const line of lines) {
    const i = line.segments.findIndex(
      (s) =>
        s.text === `(${label})` &&
        (center
          ? (s.x0 + s.x1) / 2 >= box[0] - tol && (s.x0 + s.x1) / 2 <= box[2] + tol
          : Math.abs(s.x0 - box[0]) <= tol && Math.abs(s.x1 - box[2]) <= tol) &&
        line.base >= box[1] - tol &&
        line.base <= box[3] + tol,
    );
    if (i >= 0) return { line, index: i };
  }
  return null;
}

describe.each(SYNTHETIC)('lines: %s', (name) => {
  it('every label is one exact segment at its place, on its side', async () => {
    const truth = JSON.parse(
      readFileSync(path.join(root, `fixtures/synthetic/${name}.expected.json`), 'utf8'),
    ) as ExpectedFixture;
    const pdf = await openPdf(path.join(root, `fixtures/synthetic/${name}.pdf`));
    const problems: string[] = [];
    try {
      for (let p = 0; p < truth.pageCount; p++) {
        const { items, height } = await pdf.items(p);
        const lines = buildLines(textRuns(items, height));
        for (const e of truth.equations.filter((q) => q.page === p)) {
          const hit = findLabel(lines, e.label, e.labelBox, 1.5);
          if (!hit) problems.push(`p${p} (${e.label}) not found as a segment`);
          else {
            const last = hit.line.segments.length - 1;
            const onSide = e.side === 'right' ? hit.index === last : hit.index === 0;
            if (!onSide) problems.push(`p${p} (${e.label}) not on the ${e.side} of its line`);
            if (hit.line.segments.length < 2 && e.lineCount === 1 && e.labelLine === 0) {
              // A single-line equation has its body in another segment of the same line.
              problems.push(`p${p} (${e.label}) not separated from its equation`);
            }
          }
        }
        // References are found as text too (split ones joined), e.g. "(3.6)–(3.8)", "Eq. 3.6".
        for (const r of truth.references.filter((x) => x.page === p)) {
          if (!lines.some((l) => l.text.includes(r.text)))
            problems.push(`p${p} reference "${r.text}" not in any line`);
        }
      }
    } finally {
      await pdf.close();
    }
    expect(problems).toEqual([]);
  }, 60_000);
});

const DIR = path.join(root, 'fixtures/private');
const privates: PrivateFixture[] = existsSync(DIR)
  ? readdirSync(DIR)
      .filter((f) => f.endsWith('.expected.json'))
      .map((f) => JSON.parse(readFileSync(path.join(DIR, f), 'utf8')) as PrivateFixture)
      .filter((fx) => existsSync(path.join(DIR, fx.file)))
  : [];

describe.skipIf(privates.length === 0)('lines: private scanned books', () => {
  for (const fx of privates) {
    it(`${fx.fixture}: every label clean in the OCR layer is one exact segment`, async () => {
      const pdf = await openPdf(path.join(DIR, fx.file));
      const problems: string[] = [];
      try {
        for (const p of fx.coveredPages) {
          const { items, height } = await pdf.items(p);
          const lines = buildLines(textRuns(items, height));
          for (const e of fx.equations.filter((q) => q.page === p && q.ocr === 'clean')) {
            if (!findLabel(lines, e.label, e.labelBox, fx.tolerance.labelBox, true)) {
              problems.push(`p${p} (${e.label})`);
            }
          }
        }
      } finally {
        await pdf.close();
      }
      expect(problems).toEqual([]);
    }, 120_000);
  }
});
