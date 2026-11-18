import {
  PDFDocument,
  PDFHexString,
  PDFName,
  StandardFonts,
  type PDFFont,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib';
import type {
  Box,
  DistractorType,
  ExpectedDistractor,
  ExpectedEquation,
  ExpectedFixture,
  ExpectedOutlineItem,
  ExpectedReference,
  ReferenceForm,
  Section,
} from './types.ts';

// 2: PDF outlines (bookmarks) with /XYZ destinations, and `outline` in the ground truth.
export const GENERATOR_VERSION = 2;

export interface Geometry {
  width: number;
  height: number;
  marginLeft: number;
  marginRight: number;
  marginTop: number;
  marginBottom: number;
}

/** A textbook-like trim size (7 × 10 in) with 1 in margins. */
export const DEFAULT_GEOMETRY: Geometry = {
  width: 504,
  height: 720,
  marginLeft: 72,
  marginRight: 72,
  marginTop: 72,
  marginBottom: 72,
};

const BODY_SIZE = 10.5;
const LEADING = 13;
const EQ_LEADING = 17;
const EQ_GAP = 9;
const HEADING_SIZE = 14;

export type FontKey = 'roman' | 'italic' | 'bold' | 'symbol';

/** One run of an equation line. `dy` shifts the baseline (negative = up) for sub/superscripts. */
export interface Seg {
  text: string;
  font?: FontKey;
  size?: number;
  dy?: number;
}

export type Tag =
  | { kind: 'ref'; form: ReferenceForm; labels: string[]; inIndex?: boolean }
  | { kind: 'distractor'; type: DistractorType };

/** Prose token: plain text (split into words), or an atomic tagged run recorded in the ground truth. */
export type Token = string | { text: string; tag: Tag; pieces?: string[] };

export interface EquationSpec {
  label: string;
  lines: Seg[][];
  /** Which line carries the label. Default: the last line. */
  labelLine?: number;
  side?: 'left' | 'right';
  /** Draw the label as `(`, `4.43`, `)` runs, like many real PDFs. Default true. */
  splitLabel?: boolean;
}

const round = (n: number) => Math.round(n * 100) / 100;

function union(a: Box | null, b: Box): Box {
  if (!a) return b;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Small, fast, deterministic PRNG (mulberry32). */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Generic technical vocabulary (letters only, so filler never looks like a label or reference).
const WORDS = (
  'the a of to and in is for with that as by this we can be are from which on each ' +
  'frame joint link vector velocity position orientation rotation matrix angle axis ' +
  'manipulator transform relation between compute using given defined describes terms ' +
  'respect therefore simple form point origin base tool length offset twist static force ' +
  'torque mapping coordinate system unit result chain product derivative linear angular ' +
  'motion model solution method general case known following shown written expressed'
).split(' ');

export class BookWriter {
  readonly geometry: Geometry;
  private readonly doc: PDFDocument;
  private readonly fonts: Record<FontKey, PDFFont>;
  private readonly rng: () => number;
  private readonly name: string;
  private page: PDFPage | null = null;
  private pageIndex = -1;
  /** Top of the next line, top-left coordinates. */
  private cursor = 0;
  private readonly footers: boolean;

  chapter = '1';
  section: Section = 'body';

  private readonly equations: ExpectedEquation[] = [];
  private readonly references: ExpectedReference[] = [];
  private readonly distractors: ExpectedDistractor[] = [];
  private readonly outline: ExpectedOutlineItem[] = [];

  private constructor(
    name: string,
    doc: PDFDocument,
    fonts: Record<FontKey, PDFFont>,
    rng: () => number,
    geometry: Geometry,
    footers: boolean,
  ) {
    this.name = name;
    this.doc = doc;
    this.fonts = fonts;
    this.rng = rng;
    this.geometry = geometry;
    this.footers = footers;
  }

  static async create(
    name: string,
    opts: { seed: number; geometry?: Geometry; footers?: boolean },
  ): Promise<BookWriter> {
    // updateMetadata: false keeps CreationDate/ModDate/Producer out, so output is byte-stable.
    const doc = await PDFDocument.create({ updateMetadata: false });
    const fonts = {
      roman: await doc.embedFont(StandardFonts.TimesRoman),
      italic: await doc.embedFont(StandardFonts.TimesRomanItalic),
      bold: await doc.embedFont(StandardFonts.TimesRomanBold),
      symbol: await doc.embedFont(StandardFonts.Symbol),
    };
    return new BookWriter(
      name,
      doc,
      fonts,
      makeRng(opts.seed),
      opts.geometry ?? DEFAULT_GEOMETRY,
      opts.footers ?? true,
    );
  }

  get textLeft() {
    return this.geometry.marginLeft;
  }
  get textRight() {
    return this.geometry.width - this.geometry.marginRight;
  }
  get textWidth() {
    return this.textRight - this.textLeft;
  }
  get currentPage() {
    return this.pageIndex;
  }

  random(): number {
    return this.rng();
  }

  pick<T>(items: readonly T[]): T {
    const item = items[Math.floor(this.rng() * items.length)];
    if (item === undefined) throw new Error('pick() from an empty list');
    return item;
  }

  // ---------- pages ----------

  newPage(): void {
    this.page = this.doc.addPage([this.geometry.width, this.geometry.height]);
    this.pageIndex++;
    this.cursor = this.geometry.marginTop;
    if (this.footers) {
      const text = String(this.pageIndex + 1);
      const w = this.fonts.roman.widthOfTextAtSize(text, 9);
      const baseline = this.geometry.height - this.geometry.marginBottom / 2;
      const box = this.draw(text, (this.geometry.width - w) / 2, baseline, 'roman', 9);
      this.distractors.push({ page: this.pageIndex, text, type: 'page-number', box });
    }
  }

  /** Start a new page if `height` points don't fit below the cursor. */
  private need(height: number): void {
    if (!this.page || this.cursor + height > this.geometry.height - this.geometry.marginBottom) {
      this.newPage();
    }
  }

  private currentPdfPage(): PDFPage {
    if (!this.page) throw new Error('No page yet');
    return this.page;
  }

  /** Draw one text run with its baseline at `baseline` (top-left coords); returns its glyph box. */
  private draw(text: string, x: number, baseline: number, font: FontKey, size: number): Box {
    const f = this.fonts[font];
    this.currentPdfPage().drawText(text, { x, y: this.geometry.height - baseline, size, font: f });
    const ascent = f.heightAtSize(size, { descender: false });
    const descent = f.heightAtSize(size) - ascent;
    return [
      round(x),
      round(baseline - ascent),
      round(x + f.widthOfTextAtSize(text, size)),
      round(baseline + descent),
    ];
  }

  private width(text: string, font: FontKey = 'roman', size = BODY_SIZE): number {
    return this.fonts[font].widthOfTextAtSize(text, size);
  }

  // ---------- prose ----------

  /** Adds an outline (bookmark) entry pointing at the current position on the current page. */
  outlineEntry(title: string, level: number, top = this.cursor): void {
    const prev = this.outline.at(-1);
    if (level > (prev ? prev.level + 1 : 0)) throw new Error(`outline level jumps to ${level}`);
    this.outline.push({ title, level, page: this.pageIndex, top });
  }

  heading(text: string, numberPrefix?: string): void {
    this.need(HEADING_SIZE + LEADING * 3);
    this.cursor += 8;
    const baseline = this.cursor + HEADING_SIZE;
    let x = this.textLeft;
    if (numberPrefix) {
      const box = this.draw(numberPrefix, x, baseline, 'bold', HEADING_SIZE);
      this.distractors.push({
        page: this.pageIndex,
        text: numberPrefix,
        type: 'heading-number',
        box,
      });
      x = box[2] + this.width(' ', 'bold', HEADING_SIZE) * 2;
    }
    this.draw(text, x, baseline, 'bold', HEADING_SIZE);
    this.cursor = baseline + 12;
  }

  words(count: number): string {
    return Array.from({ length: count }, () => this.pick(WORDS)).join(' ');
  }

  /** Roughly `lines` lines of filler prose. */
  filler(lines: number): void {
    this.paragraph([this.words(Math.max(1, Math.round(lines * 11.5)))]);
  }

  /** Lay out a paragraph greedily; tagged tokens are drawn as their own runs and recorded. */
  paragraph(tokens: Token[]): void {
    type Unit = { text: string; tag?: Tag; pieces?: string[] };
    const units: Unit[] = tokens.flatMap((t): Unit[] =>
      typeof t === 'string'
        ? t
            .split(/\s+/)
            .filter(Boolean)
            .map((w) => ({ text: w }))
        : [
            t.pieces
              ? { text: t.text, tag: t.tag, pieces: t.pieces }
              : { text: t.text, tag: t.tag },
          ],
    );
    const space = this.width(' ');
    let line: Unit[] = [];
    let lineWidth = 0;
    const flush = () => {
      if (line.length > 0) this.proseLine(line);
      line = [];
      lineWidth = 0;
    };
    for (const u of units) {
      const w = this.width(u.text);
      const next = line.length === 0 ? w : lineWidth + space + w;
      if (next > this.textWidth && line.length > 0) {
        flush();
        line = [u];
        lineWidth = w;
      } else {
        line.push(u);
        lineWidth = next;
      }
    }
    flush();
    this.cursor += 4;
  }

  private proseLine(units: { text: string; tag?: Tag; pieces?: string[] }[]): void {
    this.need(LEADING);
    const baseline = this.cursor + BODY_SIZE * 0.8;
    const space = this.width(' ');
    let x = this.textLeft;
    let plain: string[] = [];
    const flushPlain = () => {
      if (plain.length === 0) return;
      const text = plain.join(' ');
      const box = this.draw(text, x, baseline, 'roman', BODY_SIZE);
      x = box[2] + space;
      plain = [];
    };
    for (const u of units) {
      if (!u.tag) {
        plain.push(u.text);
        continue;
      }
      flushPlain();
      let box: Box | null = null;
      if (u.pieces) {
        let px = x;
        for (const piece of u.pieces) {
          const b = this.draw(piece, px, baseline, 'roman', BODY_SIZE);
          box = union(box, b);
          px = b[2];
        }
      } else {
        box = this.draw(u.text, x, baseline, 'roman', BODY_SIZE);
      }
      if (!box) throw new Error('empty tagged token');
      this.record(u.text, u.tag, box);
      x = box[2] + space;
    }
    flushPlain();
    this.cursor += LEADING;
  }

  private record(text: string, tag: Tag, box: Box): void {
    if (tag.kind === 'ref') {
      this.references.push({
        page: this.pageIndex,
        text,
        form: tag.form,
        labels: tag.labels,
        inIndex: tag.inIndex ?? true,
        box,
      });
    } else {
      this.distractors.push({ page: this.pageIndex, text, type: tag.type, box });
    }
  }

  /**
   * A line that is *not* prose: short text with something pushed to the right margin
   * (a list item ending in `(a)`, a bibliography year). Detectors must not take it for a label.
   */
  rightAlignedNonLabel(leftText: string, right: string, type: DistractorType): void {
    this.need(LEADING);
    const baseline = this.cursor + BODY_SIZE * 0.8;
    this.draw(leftText, this.textLeft + 18, baseline, 'roman', BODY_SIZE);
    const w = this.width(right);
    const box = this.draw(right, this.textRight - w, baseline, 'roman', BODY_SIZE);
    this.distractors.push({ page: this.pageIndex, text: right, type, box });
    this.cursor += LEADING;
  }

  // ---------- equations ----------

  equation(spec: EquationSpec): ExpectedEquation {
    const side = spec.side ?? 'right';
    const labelLine = spec.labelLine ?? spec.lines.length - 1;
    const splitLabel = spec.splitLabel ?? true;
    this.need(spec.lines.length * EQ_LEADING + EQ_GAP * 2);
    this.cursor += EQ_GAP;

    let bbox: Box | null = null;
    let labelBox: Box | null = null;
    spec.lines.forEach((segs, i) => {
      const baseline = this.cursor + EQ_LEADING * 0.75;
      const lineWidth = segs.reduce(
        (w, s) => w + this.width(s.text, s.font ?? 'roman', s.size ?? BODY_SIZE),
        0,
      );
      let x = this.textLeft + (this.textWidth - lineWidth) / 2;
      for (const s of segs) {
        const size = s.size ?? BODY_SIZE;
        const b = this.draw(s.text, x, baseline + (s.dy ?? 0), s.font ?? 'roman', size);
        bbox = union(bbox, b);
        x += this.width(s.text, s.font ?? 'roman', size);
      }
      if (i === labelLine) {
        const pieces = splitLabel ? ['(', spec.label, ')'] : [`(${spec.label})`];
        const total = this.width(`(${spec.label})`);
        let lx = side === 'right' ? this.textRight - total : this.textLeft;
        for (const p of pieces) {
          const b = this.draw(p, lx, baseline, 'roman', BODY_SIZE);
          labelBox = union(labelBox, b);
          lx += this.width(p);
        }
      }
      this.cursor += EQ_LEADING;
    });
    this.cursor += EQ_GAP;
    if (!bbox || !labelBox) throw new Error(`Equation (${spec.label}) has no label line`);

    const eq: ExpectedEquation = {
      label: spec.label,
      page: this.pageIndex,
      side,
      labelBox,
      bbox: union(bbox, labelBox),
      lineCount: spec.lines.length,
      labelLine,
      splitLabel,
      chapter: this.chapter,
      section: this.section,
    };
    this.equations.push(eq);
    return eq;
  }

  /** A random but plausible equation line. Symbol-font runs take real Unicode (θ, ω, Σ, −). */
  mathLine(): Seg[] {
    const sym = (t: string): Seg => ({ text: t, font: 'symbol' });
    const it = (t: string): Seg => ({ text: t, font: 'italic' });
    const sub = (t: string): Seg => ({ text: t, size: 7.5, dy: 2.5 });
    const sup = (t: string): Seg => ({ text: t, size: 7.5, dy: -4 });
    const lhs = this.pick([
      [sup('A'), it('T'), sub('B')],
      [it('v'), sub('i+1')],
      [sym('ω'), sub('i')],
      [it('J'), sym('('), sym('θ'), sym(')')],
      [it('x')],
    ]);
    const terms: Seg[][] = [
      [sym('θ'), sub('1')],
      [it('c'), sub('1'), it('s'), sub('2')],
      [sym('ω'), sup('2')],
      [it('l'), sub('2'), it(' cos'), sym('θ')],
      [sym('Σ'), it('F'), sub('k')],
      [it('R'), sym('−'), it('I')],
      [it('d'), sym('θ'), it('/dt')],
    ];
    const rhs: Seg[] = [];
    const n = 2 + Math.floor(this.rng() * 4);
    for (let i = 0; i < n; i++) {
      if (i > 0) rhs.push(sym(this.pick([' + ', ' − ', ' '])));
      rhs.push(...this.pick(terms));
    }
    return [...lhs, sym(' = '), ...rhs];
  }

  // ---------- output ----------

  /** Writes `/Outlines`: a tree of items with Title, Parent, Prev/Next, First/Last, Count, Dest. */
  private writeOutline(): void {
    if (this.outline.length === 0) return;
    const ctx = this.doc.context;
    const pages = this.doc.getPages();
    interface Node {
      item: ExpectedOutlineItem;
      ref: PDFRef;
      children: Node[];
    }
    const rootRef = ctx.nextRef();
    const top: Node[] = [];
    const stack: Node[] = [];
    for (const item of this.outline) {
      const node: Node = { item, ref: ctx.nextRef(), children: [] };
      while (stack.length > item.level) stack.pop();
      (stack.at(-1)?.children ?? top).push(node);
      stack.push(node);
    }
    const write = (nodes: Node[], parent: PDFRef) => {
      nodes.forEach((n, i) => {
        const page = pages[n.item.page];
        if (!page) throw new Error(`outline entry on missing page ${n.item.page}`);
        const entries: Record<string, unknown> = {
          Title: PDFHexString.fromText(n.item.title),
          Parent: parent,
          // [page /XYZ left top zoom]: PDF y grows upwards, ground truth is top-left.
          Dest: [page.ref, 'XYZ', null, this.geometry.height - n.item.top, null],
        };
        const prev = nodes[i - 1];
        const next = nodes[i + 1];
        if (prev) entries.Prev = prev.ref;
        if (next) entries.Next = next.ref;
        const first = n.children[0];
        const last = n.children.at(-1);
        if (first && last) {
          entries.First = first.ref;
          entries.Last = last.ref;
          entries.Count = -n.children.length; // negative: shown collapsed
        }
        ctx.assign(n.ref, ctx.obj(entries as never));
        write(n.children, n.ref);
      });
    };
    write(top, rootRef);
    const first = top[0];
    const last = top.at(-1);
    if (!first || !last) return;
    ctx.assign(
      rootRef,
      ctx.obj({ Type: 'Outlines', First: first.ref, Last: last.ref, Count: top.length }),
    );
    this.doc.catalog.set(PDFName.of('Outlines'), rootRef);
  }

  async save(): Promise<{ pdf: Uint8Array; expected: ExpectedFixture }> {
    this.writeOutline();
    const pdf = await this.doc.save({ useObjectStreams: true });
    const g = this.geometry;
    return {
      pdf,
      expected: {
        fixture: this.name,
        generatorVersion: GENERATOR_VERSION,
        coordinateSystem: 'pdf-points-top-left',
        pageCount: this.pageIndex + 1,
        pageSize: { width: g.width, height: g.height },
        textBlock: [g.marginLeft, g.marginTop, g.width - g.marginRight, g.height - g.marginBottom],
        equations: this.equations,
        references: this.references,
        distractors: this.distractors,
        outline: this.outline,
      },
    };
  }
}
