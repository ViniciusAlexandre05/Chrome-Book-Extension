import { useEffect, useId, useMemo, useState } from 'react';
import {
  annotationCounts,
  filterAnnotations,
  noteExcerpt,
  type AnnotationKind,
  type AnnotationRow,
  type Book,
  type BookTarget,
} from '@reader/core';
import { useRepos } from '../app-context';
import { useFeedback } from '../feedback/FeedbackProvider';
import { VirtualList } from '../book/VirtualList';
import { loadAnnotations } from './load-annotations';

/** Two lines of text per row (CSS px, like the book's lists). */
const ROW = 56;

const KINDS: readonly (readonly [AnnotationKind | null, string])[] = [
  [null, 'All'],
  ['note', 'Notes'],
  ['marker', 'Markers'],
  ['ink', 'Inked pages'],
];

const KIND_NAME: Record<AnnotationKind, string> = {
  note: 'Note',
  marker: 'Marker',
  ink: 'Ink',
};

function rowTitle(r: AnnotationRow): string {
  if (r.kind === 'marker') return r.text;
  if (r.kind === 'ink') return r.page === null ? 'Ink' : `Ink on page ${r.page + 1}`;
  const text = r.text.trim() ? noteExcerpt(r.text) : 'Handwritten note';
  return `(${r.label ?? ''}) ${text}`;
}

/**
 * A folder's Annotations tab (§9.1, T2.4.5): every equation note, marker and inked page of its
 * books, filtered by book and type; a row opens its book there (a note opens its equation).
 * Page numbers are the PDF's (1-based): printed numbers need the open book.
 */
export function AnnotationsView({
  books,
  onOpen,
}: {
  books: readonly Book[];
  onOpen: (book: Book, target: BookTarget) => void;
}) {
  const repos = useRepos();
  const feedback = useFeedback();
  const id = useId();
  const [rows, setRows] = useState<AnnotationRow[] | null>(null);
  const [bookId, setBookId] = useState<string | null>(null);
  const [kind, setKind] = useState<AnnotationKind | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadAnnotations(books, repos).then(
      (r) => {
        if (!cancelled) setRows(r);
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        if (cancelled) return;
        setRows([]);
        feedback.show('The annotations couldn’t be loaded. Try again.', { tone: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [books, repos, feedback]);

  const inBook = useMemo(
    () => (rows ? filterAnnotations(rows, { bookId, kind: null }) : []),
    [rows, bookId],
  );
  const counts = useMemo(() => annotationCounts(inBook), [inBook]);
  const shown = useMemo(() => filterAnnotations(inBook, { bookId: null, kind }), [inBook, kind]);
  const byId = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);

  if (books.length === 0) {
    return (
      <p className="folder-view__empty">
        Add books to this folder to see their notes, markers and ink here.
      </p>
    );
  }
  if (rows === null) return null;
  if (rows.length === 0) {
    return (
      <p className="folder-view__empty">
        No notes, markers or ink in this folder’s books yet. They appear here as you add them.
      </p>
    );
  }
  return (
    <div className="annotations">
      <div className="annotations__filters">
        {books.length > 1 && (
          <label className="annotations__book">
            Book{' '}
            <select value={bookId ?? ''} onChange={(e) => setBookId(e.currentTarget.value || null)}>
              <option value="">All books</option>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <fieldset className="annotations__kinds">
          <legend className="visually-hidden">Type</legend>
          {KINDS.map(([value, label]) => (
            <label key={label} className="annotations__kind">
              <input
                type="radio"
                name={`${id}-kind`}
                checked={kind === value}
                onChange={() => setKind(value)}
              />
              <span>
                {label} ({value === null ? inBook.length : counts[value]})
              </span>
            </label>
          ))}
        </fieldset>
      </div>
      {shown.length === 0 ? (
        <p className="folder-view__empty">Nothing of this type here.</p>
      ) : (
        <VirtualList
          items={shown}
          rowHeight={ROW}
          label="Annotations"
          renderRow={(r) => (
            <button
              type="button"
              className="annotations__row"
              data-kind={r.kind}
              onClick={() => {
                const book = byId.get(r.bookId);
                if (book) onOpen(book, r.target);
              }}
            >
              <span className="annotations__title">
                {r.handwritten && r.text.trim() !== '' && (
                  <span className="notes-list__hand" title="Has handwriting">
                    ✎{' '}
                  </span>
                )}
                {rowTitle(r)}
              </span>
              <span className="annotations__meta">
                {KIND_NAME[r.kind]} · {r.bookTitle}
                {r.page !== null && r.kind !== 'ink' && ` · p. ${r.page + 1}`}
              </span>
            </button>
          )}
        />
      )}
    </div>
  );
}
