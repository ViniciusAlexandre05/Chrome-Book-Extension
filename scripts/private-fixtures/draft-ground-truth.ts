/**
 * Drafts ground truth for a private (scanned, OCR-layer) book, for a human to review.
 *
 *   node scripts/private-fixtures/draft-ground-truth.ts <pdf> <firstPage>-<lastPage> <chapter> <out.json> [overlayDir]
 *
 * Pages are 0-based. Labels are found in the *rendered image* (ink isolated at the right edge of
 * the text block), so labels the OCR layer garbled or dropped are still found; the OCR text only
 * names them. Equation boxes grow from the label's line through neighbouring ink bands until a
 * prose line or a big gap. The draft is a starting point: review the overlays and fix by hand.
 * Never commit the output; it lives in fixtures/private/.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PrivateEquation, OcrQuality } from './types.ts';

type Box = [number, number, number, number];

const SCALE = 2; // device px per point
const CLEAN = /^\((\d+|[A-Z])\.(\d+)([a-z]?)\)$/;

interface Ink {
  w: number;
  h: number;
  dark: Uint8Array;
}

interface Band {
  y0: number;
  y1: number;
  x0: number;
  x1: number;
}

/** Group rows with ink in `[cx0, cx1)` into bands; gaps up to `mergeGap` px are bridged. */
function bands(
  ink: Ink,
  cx0: number,
  cx1: number,
  mergeGap: number,
  ry0 = 0,
  ry1 = ink.h,
  skipRow: (y: number, x0: number) => boolean = () => false,
): Band[] {
  const out: Band[] = [];
  let cur: Band | null = null;
  let blank = 0;
  for (let y = Math.max(0, ry0); y < Math.min(ink.h, ry1); y++) {
    let x0 = -1;
    let x1 = -1;
    for (let x = Math.max(0, cx0); x < Math.min(ink.w, cx1); x++) {
      if (ink.dark[y * ink.w + x]) {
        if (x0 < 0) x0 = x;
        x1 = x;
      }
    }
    if (x0 >= 0 && !skipRow(y, x0)) {
      if (cur && blank <= mergeGap) {
        cur.y1 = y;
        cur.x0 = Math.min(cur.x0, x0);
        cur.x1 = Math.max(cur.x1, x1);
      } else {
        cur = { y0: y, y1: y, x0, x1 };
        out.push(cur);
      }
      blank = 0;
    } else {
      blank++;
    }
  }
  return out;
}

function anyInk(ink: Ink, x0: number, x1: number, y0: number, y1: number): boolean {
  for (let y = Math.max(0, y0); y <= Math.min(ink.h - 1, y1); y++) {
    for (let x = Math.max(0, x0); x <= Math.min(ink.w - 1, x1); x++) {
      if (ink.dark[y * ink.w + x]) return true;
    }
  }
  return false;
}

/**
 * Scans carry specks: drop thin ink column runs at the box's left/right edges when a wide blank
 * gap separates them from the rest.
 */
function trimSpecks(ink: Ink, box: Box, gap: number): Box {
  const [x0, y0, x1, y1] = box;
  const runs: [number, number][] = [];
  let start = -1;
  for (let x = x0; x <= x1 + 1; x++) {
    const has = x <= x1 && anyInk(ink, x, x, y0, y1);
    if (has && start < 0) start = x;
    if (!has && start >= 0) {
      runs.push([start, x - 1]);
      start = -1;
    }
  }
  const thin = (r: [number, number]) => r[1] - r[0] < 4;
  for (;;) {
    const [a, b] = runs;
    if (!a || !b || !thin(a) || b[0] - a[1] <= gap) break;
    runs.shift();
  }
  for (;;) {
    const a = runs.at(-2);
    const b = runs.at(-1);
    if (!a || !b || !thin(b) || b[0] - a[1] <= gap) break;
    runs.pop();
  }
  const first = runs[0];
  const last = runs.at(-1);
  return first && last ? [first[0], y0, last[1], y1] : box;
}

function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
}

/** Most common value, bucketed to 2 pt. */
function mode(values: number[]): number {
  const counts = new Map<number, number>();
  for (const v of values) {
    const k = Math.round(v / 2) * 2;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let best = 0;
  let bestCount = -1;
  for (const [k, c] of counts) {
    if (c > bestCount) {
      best = k;
      bestCount = c;
    }
  }
  return best;
}

/** The slice of @napi-rs/canvas that PDF.js's Node canvas factory hands back (no DOM types here). */
interface NodeCanvasContext {
  getImageData(
    x: number,
    y: number,
    w: number,
    h: number,
  ): { width: number; height: number; data: Uint8ClampedArray };
  strokeRect(x: number, y: number, w: number, h: number): void;
  lineWidth: number;
  strokeStyle: string;
}
interface CanvasFactory {
  create(
    w: number,
    h: number,
  ): { canvas: { toBuffer(type: 'image/png'): Uint8Array }; context: NodeCanvasContext };
}

const pt = (px: number) => Math.round((px / SCALE) * 10) / 10;

async function main() {
  const [file, range, chapter, out, overlayDir] = process.argv.slice(2);
  if (!file || !range || !chapter || !out) {
    throw new Error('usage: <pdf> <first>-<last> <chapter> <out.json> [overlayDir]');
  }
  const [first, last] = range.split('-').map(Number);
  if (first === undefined || last === undefined) throw new Error('bad page range');
  const req = createRequire(import.meta.url);
  const pdfjsDir = path.dirname(req.resolve('pdfjs-dist/package.json')) + '/';
  const task = getDocument({
    data: new Uint8Array(await readFile(file)),
    verbosity: 0,
    wasmUrl: pdfjsDir + 'wasm/', // scanned books are often JBIG2, decoded by PDF.js's WASM module
    standardFontDataUrl: pdfjsDir + 'standard_fonts/',
  });
  const doc = await task.promise;
  const equations: PrivateEquation[] = [];

  for (let p = first; p <= last; p++) {
    const page = await doc.getPage(p + 1);
    const H = page.view[3] ?? 0;
    const viewport = page.getViewport({ scale: SCALE });
    const factory = (doc as unknown as { canvasFactory: CanvasFactory }).canvasFactory;
    const { canvas, context } = factory.create(viewport.width, viewport.height);
    await page.render({ canvasContext: context as never, canvas: canvas as never, viewport })
      .promise;
    const img = context.getImageData(0, 0, viewport.width, viewport.height);
    const ink: Ink = { w: img.width, h: img.height, dark: new Uint8Array(img.width * img.height) };
    for (let i = 0; i < ink.dark.length; i++) ink.dark[i] = (img.data[i * 4] ?? 255) < 128 ? 1 : 0;

    const items = (await page.getTextContent()).items.flatMap((it) =>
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
    // Text block from long OCR lines (prose), robust to the odd/even page shift of scans.
    const prose = items.filter((i) => i.x1 - i.x0 > 150 && i.base > 30);
    if (prose.length === 0) continue;
    // Justified prose lines share their start and end x, so take the most common ones; min/max
    // or percentiles get dragged by stray OCR items (margin marks, words past the margin).
    // Mode among the outer quarter only, so a cluster of indented lines can't win.
    const x0s = prose.map((i) => i.x0);
    const x1s = prose.map((i) => i.x1);
    const textLeft = mode(x0s.filter((x) => x <= quantile(x0s, 0.25)));
    const textRight = mode(x1s.filter((x) => x >= quantile(x1s, 0.75)));
    if (process.env.DEBUG_EDGES) console.log(`p${p} text ${textLeft}..${textRight}`);
    const px = (v: number) => Math.round(v * SCALE);

    // 1. Label blobs: ink at the right edge, isolated from anything on its left by a wide gap.
    const zone0 = px(textRight - 48);
    const zone1 = px(textRight + 10);
    const labels: { box: Band }[] = [];
    for (const b of bands(ink, zone0, zone1, px(1.5), px(30), ink.h - px(30))) {
      const height = (b.y1 - b.y0) / SCALE;
      const width = (b.x1 - b.x0) / SCALE;
      if (height < 5 || height > 16 || width < 14 || width > 42) continue;
      if (anyInk(ink, b.x0 - px(16), b.x0 - px(2), b.y0, b.y1)) continue;
      // Re-tighten horizontally to the blob itself.
      labels.push({ box: b });
    }

    // 2. Equation boxes from ink bands left of the label column.
    const bodyCols: [number, number] = [px(textLeft - 4), px(textRight - 48) - 1];
    // Prose rows come from OCR lines that start at the left margin (the OCR layer is well aligned).
    // Masking rows, not whole ink bands, keeps an equation whose superscripts touch the prose line
    // above from being swallowed by it; pixel tests alone fail on descender-only rows.
    const proseSpans = items
      .filter((i) => i.x0 <= textLeft + 30) // short lines too: "Given", "where", "simple form:"
      // Tall enough to cover inline super/subscripts (ᴬP₂) sticking out of the line.
      .map((i) => [px(i.base - i.h * 1.0), px(i.base + i.h * 0.35)] as const);
    const proseRow = (y: number) => proseSpans.some(([a, b]) => y >= a && y <= b);
    const body = bands(ink, bodyCols[0], bodyCols[1], px(1), px(30), ink.h - px(30), proseRow);
    const labelRows = labels.map((l) => [l.box.y0, l.box.y1] as const);
    const ownedByOther = (b: Band, mine: Band) =>
      labelRows.some(([y0, y1]) => y0 !== mine.y0 && b.y0 <= y1 && b.y1 >= y0);

    for (const { box: lb } of labels) {
      const mid = (lb.y0 + lb.y1) / 2;
      let start = body.findIndex((b) => b.y0 <= lb.y1 && b.y1 >= lb.y0);
      if (start < 0) {
        // Label beside a blank row (e.g. centered on a tall matrix): take the nearest band.
        let best = Infinity;
        body.forEach((b, i) => {
          const d = Math.abs((b.y0 + b.y1) / 2 - mid);
          if (d < best && d < px(14)) {
            best = d;
            start = i;
          }
        });
      }
      let bbox: Box = [lb.x0, lb.y0, lb.x1, lb.y1];
      if (start >= 0) {
        let lo = start;
        let hi = start;
        // An equation never spans a prose line, so a masked row between two bands is a hard stop.
        const gapOk = (a: Band, b: Band) => {
          if (b.y0 - a.y1 > px(10)) return false;
          for (let y = a.y1 + 1; y < b.y0; y++) if (proseRow(y)) return false;
          return true;
        };
        while (lo > 0) {
          const prev = body[lo - 1];
          const cur = body[lo];
          if (!prev || !cur || ownedByOther(prev, lb) || !gapOk(prev, cur)) break;
          lo--;
        }
        while (hi < body.length - 1) {
          const next = body[hi + 1];
          const cur = body[hi];
          if (!next || !cur || ownedByOther(next, lb) || !gapOk(cur, next)) break;
          hi++;
        }
        for (let i = lo; i <= hi; i++) {
          const b = body[i];
          if (!b) continue;
          bbox = [
            Math.min(bbox[0], b.x0),
            Math.min(bbox[1], b.y0),
            Math.max(bbox[2], b.x1),
            Math.max(bbox[3], b.y1),
          ];
        }
      }

      bbox = trimSpecks(ink, bbox, px(12));

      // 3. Name the label from the OCR layer.
      const lbPt: Box = [pt(lb.x0), pt(lb.y0), pt(lb.x1 + 1), pt(lb.y1 + 1)];
      const ocr = items
        .filter(
          (i) =>
            i.base >= lbPt[1] - 2 &&
            i.base - i.h * 0.8 <= lbPt[3] + 2 &&
            i.x1 > lbPt[0] - 2 &&
            i.x0 < lbPt[2] + 2,
        )
        .sort((a, b) => a.x0 - b.x0)
        .map((i) => i.str)
        .join('');
      const m = CLEAN.exec(ocr);
      const quality: OcrQuality = m ? 'clean' : ocr ? 'garbled' : 'missing';
      equations.push({
        label: m ? `${m[1]}.${m[2]}${m[3]}` : '?',
        page: p,
        side: 'right',
        labelBox: lbPt,
        bbox: [pt(bbox[0]), pt(bbox[1]), pt(bbox[2] + 1), pt(bbox[3] + 1)],
        ocr: quality,
        ocrText: ocr,
        chapter,
      });
    }

    if (overlayDir) {
      await mkdir(overlayDir, { recursive: true });
      context.lineWidth = 3;
      for (const e of equations.filter((e) => e.page === p)) {
        context.strokeStyle = e.ocr === 'clean' ? 'rgba(0,150,0,0.9)' : 'rgba(230,120,0,0.9)';
        const [x0, y0, x1, y1] = e.bbox.map((v) => v * SCALE) as Box;
        context.strokeRect(x0 - 3, y0 - 3, x1 - x0 + 6, y1 - y0 + 6);
        context.strokeStyle = 'rgba(220,0,0,0.9)';
        const [lx0, ly0, lx1, ly1] = e.labelBox.map((v) => v * SCALE) as Box;
        context.strokeRect(lx0 - 2, ly0 - 2, lx1 - lx0 + 4, ly1 - ly0 + 4);
      }
      const png = canvas.toBuffer('image/png');
      await writeFile(path.join(overlayDir, `p${String(p).padStart(3, '0')}.png`), png);
    }
    page.cleanup();
  }
  await task.destroy();

  // 4. Garbled/missing labels: infer from the numbering sequence (reviewed by hand afterwards).
  equations.forEach((e, i) => {
    if (e.label !== '?') return;
    const prev = equations
      .slice(0, i)
      .reverse()
      .find((q) => q.label !== '?');
    const m = prev && /^(.+)\.(\d+)$/.exec(prev.label);
    if (m) e.label = `${m[1]}.${Number(m[2]) + equations.slice(equations.indexOf(prev), i).length}`;
  });
  await writeFile(out, JSON.stringify(equations, null, 2) + '\n');
  console.log(
    `${equations.length} labels: ${equations.filter((e) => e.ocr === 'clean').length} clean, ` +
      `${equations.filter((e) => e.ocr === 'garbled').length} garbled, ${equations.filter((e) => e.ocr === 'missing').length} missing`,
  );
}

await main();
