/**
 * The folder's Annotations view (§9.1, T2.4.5): every equation note, marker and inked page of
 * the folder's books in one list, filtered by book or type. Rows carry where to open the book.
 */
import type { EquationEntry } from '../model/records.ts';
import { compareLabels, resolveLabel } from '../equations/resolve.ts';

export type AnnotationKind = 'note' | 'marker' | 'ink';

/** Where to open a book: a place, and for a note the equation whose window to open there. */
export interface BookTarget {
  page?: number;
  pageOffset?: number;
  zoom?: number;
  label?: string;
}

export interface AnnotationRow {
  /** The record's id (unique across kinds: they're UUIDs). */
  id: string;
  kind: AnnotationKind;
  bookId: string;
  bookTitle: string;
  /** 0-based; null for a note whose equation the index doesn't (yet) know. */
  page: number | null;
  /** The note's equation label. */
  label?: string;
  /** The note's text, the marker's name; empty for ink. */
  text: string;
  /** A note with handwriting. */
  handwritten?: boolean;
  updatedAt: number;
  target: BookTarget;
}

export interface BookAnnotations {
  book: { id: string; title: string };
  notes: readonly {
    id: string;
    label: string;
    text: string;
    handwritten: boolean;
    updatedAt: number;
  }[];
  markers: readonly {
    id: string;
    name: string;
    page: number;
    pageOffset: number;
    zoom: number;
    updatedAt: number;
  }[];
  ink: readonly { id: string; page: number; updatedAt: number }[];
  /** The book's equations (index with the reader's fixes), to place notes on a page. */
  entries: readonly EquationEntry[];
}

/** On the same page: markers (where you stopped), then notes, then the page's ink. */
const KIND_ORDER: Record<AnnotationKind, number> = { marker: 0, note: 1, ink: 2 };

/** All rows, book by book (in the given order), then by page; blank notes are left out. */
export function annotationRows(books: readonly BookAnnotations[]): AnnotationRow[] {
  const out: AnnotationRow[] = [];
  for (const b of books) {
    const rows: AnnotationRow[] = [];
    const base = { bookId: b.book.id, bookTitle: b.book.title };
    for (const m of b.markers) {
      rows.push({
        ...base,
        id: m.id,
        kind: 'marker',
        page: m.page,
        text: m.name,
        updatedAt: m.updatedAt,
        target: { page: m.page, pageOffset: m.pageOffset, zoom: m.zoom },
      });
    }
    for (const n of b.notes) {
      if (n.text.trim() === '' && !n.handwritten) continue;
      // The first place the label is defined: notes belong to the equation, not a page.
      const page = resolveLabel(b.entries, n.label, 0)?.page ?? null;
      rows.push({
        ...base,
        id: n.id,
        kind: 'note',
        page,
        label: n.label,
        text: n.text,
        handwritten: n.handwritten,
        updatedAt: n.updatedAt,
        target: page === null ? { label: n.label } : { page, label: n.label },
      });
    }
    for (const i of b.ink) {
      rows.push({
        ...base,
        id: i.id,
        kind: 'ink',
        page: i.page,
        text: '',
        updatedAt: i.updatedAt,
        target: { page: i.page, pageOffset: 0 },
      });
    }
    rows.sort(
      (x, y) =>
        (x.page ?? Infinity) - (y.page ?? Infinity) ||
        KIND_ORDER[x.kind] - KIND_ORDER[y.kind] ||
        compareLabels(x.label ?? '', y.label ?? '') ||
        x.text.localeCompare(y.text),
    );
    out.push(...rows);
  }
  return out;
}

export interface AnnotationFilter {
  /** Only this book (null: all). */
  bookId: string | null;
  /** Only this type (null: all). */
  kind: AnnotationKind | null;
}

export function filterAnnotations(
  rows: readonly AnnotationRow[],
  filter: AnnotationFilter,
): AnnotationRow[] {
  return rows.filter(
    (r) =>
      (filter.bookId === null || r.bookId === filter.bookId) &&
      (filter.kind === null || r.kind === filter.kind),
  );
}

/** How many of each type, for the filter's labels. */
export function annotationCounts(rows: readonly AnnotationRow[]): Record<AnnotationKind, number> {
  const counts = { note: 0, marker: 0, ink: 0 };
  for (const r of rows) counts[r.kind]++;
  return counts;
}
