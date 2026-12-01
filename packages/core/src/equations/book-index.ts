/**
 * The equation index of a book, built progressively (PLAN.md §3.5, T1.2.5). Pages arrive in any
 * order (outward from where the reader is); every snapshot re-derives labels over all pages so
 * far, because the style and the numbering are book-wide. Pure; runs in the indexer worker.
 *
 * Digital pages: labels from the text (`detectLabels`), boxes from text lines.
 * Scanned pages (`addScanPage`): labels are ink blobs named from the text layer, our OCR and the
 * numbering sequence (`nameLabels`); boxes from the ink. References always come from the text.
 */
import type { EquationEntry, IndexedReference } from '../model/records.ts';
import { equationBox, lineOfLabel } from './bbox.ts';
import { nameLabels, parseLabel } from './label-names.ts';
import {
  detectLabels,
  estimateTextBlock,
  findLabelCandidates,
  learnStyle,
  type LabelSide,
  type LabelStyle,
} from './labels.ts';
import type { Line } from './lines.ts';
import { findReferences } from './references.ts';
import type { ScanBlob } from './scan-page.ts';

/** Bump when detection changes: stored indexes of an older version are rebuilt (§3.5). */
// 3 (T2.2.9): positions in the shown page box (origin and rotation applied).
export const INDEX_VERSION = 3;

export interface IndexSnapshot {
  entries: EquationEntry[];
  references: IndexedReference[];
  style: LabelStyle | null;
  indexedPages: number[];
}

interface PageData {
  lines: readonly Line[];
  /** Present for scanned pages: label blobs with their readings. */
  blobs?: readonly ScanBlob[];
}

export class BookIndex {
  private readonly pages = new Map<number, PageData>();

  addPage(page: number, lines: readonly Line[]): void {
    this.pages.set(page, { lines });
  }

  addScanPage(page: number, lines: readonly Line[], blobs: readonly ScanBlob[]): void {
    this.pages.set(page, { lines, blobs });
  }

  has(page: number): boolean {
    return this.pages.has(page);
  }

  get size(): number {
    return this.pages.size;
  }

  /** The label side learned from clean text labels so far (scans need it to look for blobs). */
  currentSide(): LabelSide {
    const candidates = [...this.pages.entries()].flatMap(([page, { lines }]) => {
      const block = estimateTextBlock(lines);
      return block ? findLabelCandidates(page, lines, block) : [];
    });
    return learnStyle(candidates)?.side ?? 'right';
  }

  /** Labels, equation boxes and references over every page added so far. */
  snapshot(): IndexSnapshot {
    const sorted = [...this.pages.entries()].sort((a, b) => a[0] - b[0]);
    const texts = sorted.map(([page, d]) => ({ page, lines: d.lines }));
    const scanned = sorted.some(([, d]) => d.blobs);
    const entries: EquationEntry[] = [];
    let style: LabelStyle | null;
    const definitions = new Map<number, [number, number, number, number][]>();

    if (scanned) {
      // Blobs in reading order, named together (the numbering runs across pages).
      const blobs = sorted.flatMap(([page, d]) =>
        (d.blobs ?? []).map((b) => ({ page, b })).sort((x, y) => x.b.box[1] - y.b.box[1]),
      );
      const named = nameLabels(
        blobs.map(({ b }) => ({ text: b.text, ocr: b.ocr, garbled: b.garbled })),
      );
      blobs.forEach(({ page, b }, i) => {
        const n = named[i];
        if (!n || !parseLabel(n.label)) return;
        entries.push({ label: n.label, page, bbox: b.inkBox, confidence: n.confidence });
        const defs = definitions.get(page) ?? [];
        defs.push([...b.box]);
        definitions.set(page, defs);
      });
      style = detectLabels(texts).style;
    } else {
      const detected = detectLabels(texts);
      style = detected.style;
      for (const { page, lines } of texts) {
        const own = detected.labels.filter((l) => l.page === page);
        const block = estimateTextBlock(lines);
        const labelLines = new Set(own.map((l) => lineOfLabel(lines, l.labelBox)));
        for (const l of own) {
          const li = lineOfLabel(lines, l.labelBox);
          const bbox =
            block && li >= 0 ? equationBox(lines, li, l.labelBox, block, labelLines) : l.labelBox;
          entries.push({ label: l.label, page, bbox, confidence: l.confidence });
        }
        definitions.set(
          page,
          own.map((l) => [...l.labelBox]),
        );
      }
    }

    const references: IndexedReference[] = [];
    for (const { page, lines } of texts) {
      for (const r of findReferences(page, lines, definitions.get(page) ?? [])) {
        references.push({ page, labels: r.labels, spans: r.spans });
      }
    }
    return { entries, references, style, indexedPages: texts.map((t) => t.page) };
  }
}
