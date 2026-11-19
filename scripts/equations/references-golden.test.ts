/**
 * Reference parser golden tests (T1.2.4) on PDF.js text: exactly the expected references (text,
 * form, labels, box), no distractors, and links only for labels that exist.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildLines,
  detectLabels,
  findReferences,
  linkable,
  textRuns,
  type Line,
  type Reference,
} from '../../packages/core/src/index.ts';
import type { ExpectedFixture } from '../fixtures/types.ts';
import { openPdf } from '../lib/pdf-node.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FIXTURES = [
  'references',
  'distractors',
  'right-labels',
  'left-labels',
  'exercises-duplicates',
  'long-book',
];

describe.each(FIXTURES)('references: %s', (name) => {
  it('finds exactly the expected references, and links only known labels', async () => {
    const truth = JSON.parse(
      readFileSync(path.join(root, `fixtures/synthetic/${name}.expected.json`), 'utf8'),
    ) as ExpectedFixture;
    const pdf = await openPdf(path.join(root, `fixtures/synthetic/${name}.pdf`));
    try {
      const pages: { page: number; lines: Line[] }[] = [];
      for (let p = 0; p < truth.pageCount; p++) {
        const { items, height } = await pdf.items(p);
        pages.push({ page: p, lines: buildLines(textRuns(items, height)) });
      }
      const { labels } = detectLabels(pages);
      const found: Reference[] = pages.flatMap(({ page, lines }) =>
        findReferences(
          page,
          lines,
          labels.filter((l) => l.page === page).map((l) => l.labelBox),
        ),
      );
      const key = (r: { page: number; text: string; form: string; labels: string[] }) =>
        `${r.page}|${r.text}|${r.form}|${r.labels.join(',')}`;
      expect(found.map(key).sort()).toEqual(truth.references.map(key).sort());
      // y within 4 pt like equation boxes (line band: font height, not ascent). x within 6 pt: PDF.js
      // merges a line into one run and has no per-glyph positions, so a reference inside a long
      // run is placed from typical glyph widths (worst case ~5.5 pt on 20+ pt wide targets).
      const off: string[] = [];
      for (const r of found) {
        const e = truth.references.find((x) => key(x) === key(r))!;
        const dx = Math.max(Math.abs(r.box[0] - e.box[0]), Math.abs(r.box[2] - e.box[2]));
        const dy = Math.max(Math.abs(r.box[1] - e.box[1]), Math.abs(r.box[3] - e.box[3]));
        if (dx > 6 || dy > 4)
          off.push(`p${r.page} ${r.text}: dx ${dx.toFixed(1)} dy ${dy.toFixed(1)}`);
      }
      expect(off).toEqual([]);
      // Links only where the label exists in the book.
      const known = new Set(labels.map((l) => l.label));
      const linked = linkable(found, known).flatMap((r) => r.spans.map((s) => s.label));
      const expectedLinked = truth.references
        .filter((r) => r.inIndex)
        .flatMap((r) => r.labels.filter((l) => known.has(l)));
      expect(linked.sort()).toEqual(expectedLinked.sort());
    } finally {
      await pdf.close();
    }
  }, 180_000);
});
