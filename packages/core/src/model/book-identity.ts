/**
 * Book identity (PLAN.md §3.1): the PDF.js fingerprint is known as soon as the file opens; the
 * SHA-256 of the bytes arrives later from a worker. These pure functions decide what to store.
 */
import type { Book, PageSize } from './records.ts';

/** What the open pipeline observes about the file, before hashing. */
export interface ObservedBook {
  fingerprint: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  /** Document title from the PDF's metadata, if any. */
  metadataTitle: string | null;
}

/** Title shown in the Library: the PDF's own title when it's meaningful, else the file name. */
export function bookTitle(fileName: string, metadataTitle: string | null): string {
  const meta = metadataTitle?.trim() ?? '';
  // Many PDFs carry junk titles ("untitled", "Microsoft Word - x.doc", a bare file name).
  const junk = /^(untitled|title|document|microsoft word - .*|.*\.(pdf|docx?|tex|dvi))$/i;
  if (meta.length >= 3 && !junk.test(meta)) return meta;
  return fileName.replace(/\.pdf$/i, '').trim() || 'Untitled';
}

/**
 * Changes to apply to a stored book when it's opened again. A different size or page count
 * under the same fingerprint means the file was edited: the hash is cleared so it's recomputed,
 * and page sizes are read again.
 */
export function reopenChanges(
  stored: Book,
  observed: ObservedBook,
  now: number,
): { changes: Partial<Book>; contentChanged: boolean } {
  const contentChanged =
    stored.fileSize !== observed.fileSize || stored.pageCount !== observed.pageCount;
  const changes: Partial<Book> = { lastOpenedAt: now, fileName: observed.fileName };
  if (contentChanged) {
    Object.assign(changes, {
      fileSize: observed.fileSize,
      pageCount: observed.pageCount,
      pageSizes: [],
      sha256: null,
    });
  }
  return { changes, contentChanged };
}

export type HashOutcome =
  /** First hash for this book: store it. */
  | { kind: 'store' }
  /** Matches what we had. */
  | { kind: 'same' }
  /** Same fingerprint, different bytes: the file was modified. Store the new hash. */
  | { kind: 'changed'; previous: string };

export function reconcileHash(stored: string | null, computed: string): HashOutcome {
  if (stored === null) return { kind: 'store' };
  if (stored === computed) return { kind: 'same' };
  return { kind: 'changed', previous: stored };
}

/**
 * Page sizes for layout before all pages have been measured: known sizes as they are, unknown
 * ones guessed as the first known size (books are nearly always uniform), so the scrollbar is
 * right from the first frame and only shifts if a later page really differs.
 */
export function fillPageSizes(
  known: readonly (PageSize | undefined)[],
  pageCount: number,
): PageSize[] {
  const fallback: PageSize = known.find((s): s is PageSize => s !== undefined) ?? [612, 792];
  return Array.from({ length: pageCount }, (_, i) => known[i] ?? fallback);
}
