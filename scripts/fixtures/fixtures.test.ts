import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { CASES, LONG_BOOK_PAGES } from './cases.ts';
import { FIXTURE_DIR, serializeExpected } from '../make-fixtures.ts';
import type { Box, ExpectedFixture } from './types.ts';

interface Built {
  pdf: Uint8Array;
  expected: ExpectedFixture;
}

const built = new Map<string, Built>();

beforeAll(async () => {
  for (const c of CASES) built.set(c.name, await c.build());
}, 60_000);

function get(name: string): Built {
  const b = built.get(name);
  if (!b) throw new Error(`no fixture ${name}`);
  return b;
}

describe('determinism', () => {
  it('builds identical bytes twice in a row', async () => {
    for (const c of CASES.filter((c) => c.name !== 'long-book')) {
      const again = await c.build();
      expect(Buffer.from(again.pdf).equals(Buffer.from(get(c.name).pdf)), c.name).toBe(true);
    }
  });

  it.each(CASES.map((c) => c.name))(
    'committed %s matches the generator (run pnpm fixtures)',
    async (name) => {
      const b = get(name);
      const pdf = await readFile(path.join(FIXTURE_DIR, `${name}.pdf`));
      const json = await readFile(path.join(FIXTURE_DIR, `${name}.expected.json`), 'utf8');
      expect(pdf.equals(Buffer.from(b.pdf))).toBe(true);
      expect(json).toBe(serializeExpected(b.expected));
    },
  );
});

const inside = (inner: Box, outer: Box, tol = 0.01) =>
  inner[0] >= outer[0] - tol &&
  inner[1] >= outer[1] - tol &&
  inner[2] <= outer[2] + tol &&
  inner[3] <= outer[3] + tol;

describe('ground truth is self-consistent', () => {
  it.each(CASES.map((c) => c.name))('%s', (name) => {
    const { expected: e } = get(name);
    const known = new Set(e.equations.map((q) => q.label));
    expect(e.equations.length).toBeGreaterThan(0);
    for (const q of e.equations) {
      expect(q.page).toBeLessThan(e.pageCount);
      expect(inside(q.labelBox, q.bbox), q.label).toBe(true);
      expect(inside(q.bbox, e.textBlock, 0.5), q.label).toBe(true);
      // Labels sit flush with the text block edge on their side.
      if (q.side === 'right') expect(q.labelBox[2]).toBeCloseTo(e.textBlock[2], 1);
      else expect(q.labelBox[0]).toBeCloseTo(e.textBlock[0], 1);
      expect(q.labelLine).toBeLessThan(q.lineCount);
    }
    for (const r of e.references) {
      for (const l of r.labels) expect(known.has(l), `${r.text} → ${l}`).toBe(r.inIndex);
    }
    // Labels are unique within a chapter section; duplicates only come from exercises.
    const keys = e.equations.map((q) => `${q.chapter}/${q.section}/${q.label}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('covers every case the task asks for', () => {
    const all = CASES.map((c) => get(c.name).expected);
    const eqs = all.flatMap((e) => e.equations);
    const refs = all.flatMap((e) => e.references);
    const dis = all.flatMap((e) => e.distractors);
    expect(eqs.some((q) => q.side === 'right' && q.lineCount === 1)).toBe(true);
    expect(eqs.some((q) => q.side === 'right' && q.lineCount > 1)).toBe(true);
    expect(eqs.some((q) => q.side === 'left')).toBe(true);
    expect(eqs.some((q) => q.splitLabel) && eqs.some((q) => !q.splitLabel)).toBe(true);
    for (const form of ['paren', 'range', 'and', 'eq', 'eqs', 'equation'] as const) {
      expect(
        refs.some((r) => r.form === form),
        form,
      ).toBe(true);
    }
    expect(refs.some((r) => !r.inIndex)).toBe(true);
    for (const t of ['figure', 'section', 'year', 'item'] as const) {
      expect(
        dis.some((d) => d.type === t),
        t,
      ).toBe(true);
    }
    const dup = get('exercises-duplicates').expected.equations;
    expect(dup.filter((q) => q.label === '3.1').map((q) => q.section)).toEqual([
      'body',
      'exercises',
    ]);
    expect(get('long-book').expected.pageCount).toBe(LONG_BOOK_PAGES);
  });
});

// ---------- what PDF.js actually extracts ----------

interface Item {
  str: string;
  x0: number;
  x1: number;
  /** Baseline, top-left origin. */
  baseline: number;
}

async function extract(pdf: Uint8Array, pages: number[]): Promise<Map<number, Item[]>> {
  // PDF.js may transfer (detach) the buffer it is given, so pass a copy.
  const task = getDocument({ data: pdf.slice(), verbosity: 0 });
  const doc = await task.promise;
  const out = new Map<number, Item[]>();
  try {
    for (const p of pages) {
      const page = await doc.getPage(p + 1);
      const height = page.view[3] ?? 0;
      const content = await page.getTextContent();
      const items: Item[] = [];
      for (const it of content.items) {
        if (!('str' in it) || it.str.trim() === '') continue;
        const [, , , , x, y] = it.transform as number[];
        items.push({
          str: it.str,
          x0: x ?? 0,
          x1: (x ?? 0) + it.width,
          baseline: height - (y ?? 0),
        });
      }
      out.set(p, items);
    }
  } finally {
    await task.destroy();
  }
  return out;
}

/** Items whose baseline lies in the box's vertical span and that overlap it horizontally. */
function itemsIn(items: Item[], box: Box): Item[] {
  return items
    .filter((i) => i.baseline >= box[1] && i.baseline <= box[3] && i.x1 > box[0] && i.x0 < box[2])
    .sort((a, b) => a.x0 - b.x0);
}

const squash = (s: string) => s.replace(/\s+/g, '');

async function checkAgainstPdfJs(name: string, pageFilter?: (p: number) => boolean) {
  const { pdf, expected: e } = get(name);
  const pages = Array.from({ length: e.pageCount }, (_, i) => i).filter(pageFilter ?? (() => true));
  const text = await extract(pdf, pages);
  const on = (p: number) => text.get(p);

  for (const q of e.equations) {
    const items = on(q.page);
    if (!items) continue;
    // A label is isolated on its line: exactly the label's glyphs inside its box.
    const hit = itemsIn(items, q.labelBox);
    expect(squash(hit.map((i) => i.str).join('')), `label ${q.label}`).toBe(`(${q.label})`);
    expect(hit[0]?.x0).toBeCloseTo(q.labelBox[0], 1);
    expect(hit.at(-1)?.x1).toBeCloseTo(q.labelBox[2], 1);
  }
  for (const r of [...e.references, ...e.distractors]) {
    const items = on(r.page);
    if (!items) continue;
    // Inside prose PDF.js may merge a run with its neighbours, so require containment only.
    const joined = squash(
      itemsIn(items, r.box)
        .map((i) => i.str)
        .join(''),
    );
    expect(joined, `${name} p${r.page}: ${r.text}`).toContain(squash(r.text));
  }
}

describe('ground truth matches PDF.js text extraction', () => {
  for (const c of CASES) {
    const filter =
      c.name === 'long-book' ? (p: number) => [0, 1, 40, 517, 999].includes(p) : undefined;
    it(c.name, () => checkAgainstPdfJs(c.name, filter), 30_000);
  }
});

describe('outline matches what PDF.js reads', () => {
  it('long-book: titles, nesting, destination pages and tops', async () => {
    const { pdf, expected } = get('long-book');
    expect(expected.outline.length).toBeGreaterThan(50);
    const task = getDocument({ data: pdf.slice(), verbosity: 0 });
    const doc = await task.promise;
    try {
      type Item = { title: string; dest: unknown; items: Item[] };
      const flat: { title: string; level: number; dest: unknown }[] = [];
      const walk = (items: Item[], level: number) => {
        for (const it of items) {
          flat.push({ title: it.title, level, dest: it.dest });
          walk(it.items, level + 1);
        }
      };
      walk(((await doc.getOutline()) ?? []) as Item[], 0);
      expect(flat.map((f) => [f.title, f.level])).toEqual(
        expected.outline.map((o) => [o.title, o.level]),
      );
      // Spot-check destinations: page index and /XYZ top (PDF y-up → top-left).
      for (const i of [0, 1, 2, flat.length - 1]) {
        const dest = flat[i]!.dest as [
          { num: number; gen: number },
          { name: string },
          null,
          number,
        ];
        expect(dest[1].name).toBe('XYZ');
        expect(await doc.getPageIndex(dest[0])).toBe(expected.outline[i]!.page);
        expect(expected.pageSize.height - dest[3]).toBeCloseTo(expected.outline[i]!.top, 3);
      }
    } finally {
      await task.destroy();
    }
  }, 60_000);

  it('books without an outline have none', () => {
    expect(get('right-labels').expected.outline).toEqual([]);
  });
});
