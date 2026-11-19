/**
 * The equation index of a book, built progressively (PLAN.md §3.5, T1.2.5). Pages arrive in any
 * order (outward from where the reader is); every snapshot re-derives labels over all pages so
 * far, because the style and the numbering are book-wide. Pure; runs in the indexer worker.
 */
import type { EquationEntry, IndexedReference } from '../model/records.ts';
import { equationBox, lineOfLabel } from './bbox.ts';
import { detectLabels, estimateTextBlock, type LabelStyle } from './labels.ts';
import type { Line } from './lines.ts';
import { findReferences } from './references.ts';

/** Bump when detection changes: stored indexes of an older version are rebuilt (§3.5). */
export const INDEX_VERSION = 1;

export interface IndexSnapshot {
  entries: EquationEntry[];
  references: IndexedReference[];
  style: LabelStyle | null;
  indexedPages: number[];
}

export class BookIndex {
  private readonly pages = new Map<number, readonly Line[]>();

  addPage(page: number, lines: readonly Line[]): void {
    this.pages.set(page, lines);
  }

  has(page: number): boolean {
    return this.pages.has(page);
  }

  get size(): number {
    return this.pages.size;
  }

  /** Labels, equation boxes and references over every page added so far. */
  snapshot(): IndexSnapshot {
    const texts = [...this.pages.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([page, lines]) => ({ page, lines }));
    const { labels, style } = detectLabels(texts);
    const entries: EquationEntry[] = [];
    const references: IndexedReference[] = [];
    for (const { page, lines } of texts) {
      const own = labels.filter((l) => l.page === page);
      const block = estimateTextBlock(lines);
      const labelLines = new Set(own.map((l) => lineOfLabel(lines, l.labelBox)));
      for (const l of own) {
        const li = lineOfLabel(lines, l.labelBox);
        const bbox =
          block && li >= 0 ? equationBox(lines, li, l.labelBox, block, labelLines) : l.labelBox;
        entries.push({ label: l.label, page, bbox, confidence: l.confidence });
      }
      for (const r of findReferences(
        page,
        lines,
        own.map((l) => l.labelBox),
      )) {
        references.push({ page, labels: r.labels, spans: r.spans });
      }
    }
    return { entries, references, style, indexedPages: texts.map((t) => t.page) };
  }
}
