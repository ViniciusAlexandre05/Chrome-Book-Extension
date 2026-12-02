import {
  annotationRows,
  applyOverrides,
  type AnnotationRow,
  type Book,
  type BookAnnotations,
} from '@reader/core';
import type { Repositories } from '@reader/storage';

/**
 * Reads the annotations of a folder's books (T2.4.5): notes, markers and inked pages, plus each
 * book's equations to place notes on a page. Only small records stay in memory: ink strokes are
 * dropped right after reading.
 */
export async function loadAnnotations(
  books: readonly Book[],
  repos: Repositories,
): Promise<AnnotationRow[]> {
  const all = await Promise.all(
    books.map(async (book): Promise<BookAnnotations> => {
      const [notes, markers, ink, index, overrides] = await Promise.all([
        repos.equationNotes.forBook(book.id),
        repos.markers.forBook(book.id),
        repos.pageInk.forBook(book.id),
        repos.equationIndex.getForBook(book.id),
        repos.equationOverrides.forBook(book.id),
      ]);
      return {
        book: { id: book.id, title: book.title },
        notes: notes.map((n) => ({
          id: n.id,
          label: n.label,
          text: n.text,
          handwritten: (n.ink?.length ?? 0) > 0,
          updatedAt: n.updatedAt,
        })),
        markers: markers.map(({ id, name, page, pageOffset, zoom, updatedAt }) => ({
          id,
          name,
          page,
          pageOffset,
          zoom,
          updatedAt,
        })),
        ink: ink.map(({ id, page, updatedAt }) => ({ id, page, updatedAt })),
        entries: applyOverrides(
          index?.entries ?? [],
          overrides.map(({ label, page, bbox }) => ({ label, page, bbox })),
        ),
      };
    }),
  );
  return annotationRows(all);
}
