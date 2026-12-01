import {
  bookTitle,
  fillPageSizes,
  reconcileHash,
  reopenChanges,
  type Book,
  type OpenedFile,
  type PageSize,
  type Platform,
} from '@reader/core';
import type { Repositories } from '@reader/storage';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { hashFile } from '../pdf/hash-file';
import { openPdfDocument } from '../pdf/open-pdf';

/** Hashing starts after first paint has had the disk and CPU to itself. */
const HASH_DELAY_MS = 1500;
/** Pages measured between yields while reading page sizes in the background. */
const MEASURE_BATCH = 25;

export interface BookSession {
  readonly file: OpenedFile;
  readonly doc: PDFDocumentProxy;
  readonly book: Book;
  readonly pageCount: number;
  /** Sizes in points for layout: measured where known, the first size elsewhere (filled). */
  pageSizes(): PageSize[];
  /** Called when background measuring changed the sizes. Returns an unsubscribe function. */
  onPageSizes(listener: (sizes: PageSize[]) => void): () => void;
  /** Resolves when background work (sizes, hash) has settled; for tests and the bench. */
  readonly settled: Promise<void>;
  close(): Promise<void>;
}

export interface OpenBookDeps {
  platform: Platform;
  repos: Repositories;
  now?: () => number;
  /** Report background failures (they never break reading). */
  onBackgroundError?: (err: unknown) => void;
}

async function pageSize(doc: PDFDocumentProxy, index: number): Promise<PageSize> {
  const page = await doc.getPage(index + 1);
  const { width, height } = page.getViewport({ scale: 1 }); // includes the page's /Rotate
  return [width, height];
}

const yieldToMain = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Opens a book: PDF.js document, stored `Book` record (created or updated), page sizes. The
 * first page's size is measured up front so it can paint at once; the rest are measured in the
 * background and stored once complete. The SHA-256 is computed in a worker afterwards (§3.1).
 */
export async function openBook(file: OpenedFile, deps: OpenBookDeps): Promise<BookSession> {
  const { platform, repos } = deps;
  const now = deps.now ?? Date.now;
  const doc = await openPdfDocument(file, platform);
  const ac = new AbortController();

  try {
    const fingerprint = doc.fingerprints[0] ?? '';
    const [metadata, firstSize] = await Promise.all([
      doc.getMetadata().catch(() => null),
      pageSize(doc, 0),
    ]);
    const info = metadata?.info as { Title?: unknown } | undefined;
    const observed = {
      fingerprint,
      fileName: file.name,
      fileSize: file.size,
      pageCount: doc.numPages,
      metadataTitle: typeof info?.Title === 'string' ? info.Title : null,
    };

    const existing = fingerprint ? await repos.books.byFingerprint(fingerprint) : undefined;
    let book: Book;
    if (existing) {
      book = await repos.books.update(
        existing.id,
        reopenChanges(existing, observed, now()).changes,
      );
    } else {
      book = await repos.books.create({
        title: bookTitle(file.name, observed.metadataTitle),
        fileName: file.name,
        fileSize: file.size,
        fingerprint,
        sha256: null,
        pageCount: doc.numPages,
        pageSizes: [],
        lastOpenedAt: now(),
        indexVersion: 0,
        folderIds: [],
        handleKey: null,
        lastPosition: null,
      });
    }

    const complete = book.pageSizes.length === doc.numPages;
    const known: (PageSize | undefined)[] = complete ? [...book.pageSizes] : [firstSize];
    let sizes = fillPageSizes(known, doc.numPages);
    const listeners = new Set<(s: PageSize[]) => void>();
    const report = (err: unknown) => {
      if (ac.signal.aborted) return;
      if (import.meta.env.DEV) console.error(err);
      deps.onBackgroundError?.(err);
    };

    const measure = async () => {
      if (complete) return;
      for (let i = 1; i < doc.numPages; i++) {
        if (ac.signal.aborted) return;
        known[i] = await pageSize(doc, i);
        if (i % MEASURE_BATCH === 0) await yieldToMain();
      }
      const measured = known as PageSize[];
      const changed = measured.some((s, i) => s[0] !== sizes[i]?.[0] || s[1] !== sizes[i]?.[1]);
      sizes = measured;
      if (changed) for (const l of listeners) l(sizes);
      await repos.books.update(book.id, { pageSizes: measured });
    };

    const hash = async () => {
      await new Promise((r) => setTimeout(r, HASH_DELAY_MS));
      if (ac.signal.aborted) return;
      const hex = await hashFile(file, platform, ac.signal);
      const current = await repos.books.get(book.id);
      if (!current) return;
      const outcome = reconcileHash(current.sha256, hex);
      if (outcome.kind === 'changed' && import.meta.env.DEV) {
        console.warn(`Book ${book.id}: same fingerprint, new content (was ${outcome.previous})`);
      }
      if (outcome.kind !== 'same') await repos.books.update(book.id, { sha256: hex });
    };

    const remember = async () => {
      if (book.handleKey) return;
      const key = await platform.persistHandle(file);
      if (key && !ac.signal.aborted) await repos.books.update(book.id, { handleKey: key });
    };

    const settled = Promise.all([
      measure().catch(report),
      hash().catch(report),
      remember().catch(report),
    ]).then(() => undefined);

    return {
      file,
      doc,
      book,
      pageCount: doc.numPages,
      pageSizes: () => sizes,
      onPageSizes(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      settled,
      async close() {
        ac.abort();
        listeners.clear();
        await doc.loadingTask.destroy();
        platform.closeFile(file);
      },
    };
  } catch (err) {
    ac.abort();
    await doc.loadingTask.destroy();
    throw err;
  }
}

/**
 * Puts a book in the library without opening it (adding PDFs to a folder, T2.4.3): reads its
 * identity (fingerprint, title, page count), creates the `Book` or finds the existing one, and
 * keeps access to the file where it is (keep in place). Not "opened": `lastOpenedAt` is left
 * alone (0 for a new book), page sizes and the hash come on the first real open.
 */
export async function registerBook(
  file: OpenedFile,
  deps: Pick<OpenBookDeps, 'platform' | 'repos'>,
  /** The file is a new copy (copied or moved, T2.4.3b): the book now reads from it. */
  { replaceHandle = false }: { replaceHandle?: boolean } = {},
): Promise<Book> {
  const { platform, repos } = deps;
  const doc = await openPdfDocument(file, platform);
  try {
    const fingerprint = doc.fingerprints[0] ?? '';
    const metadata = await doc.getMetadata().catch(() => null);
    const info = metadata?.info as { Title?: unknown } | undefined;
    const existing = fingerprint ? await repos.books.byFingerprint(fingerprint) : undefined;
    let book =
      existing ??
      (await repos.books.create({
        title: bookTitle(file.name, typeof info?.Title === 'string' ? info.Title : null),
        fileName: file.name,
        fileSize: file.size,
        fingerprint,
        sha256: null,
        pageCount: doc.numPages,
        pageSizes: [],
        lastOpenedAt: 0,
        indexVersion: 0,
        folderIds: [],
        handleKey: null,
        lastPosition: null,
      }));
    if (!book.handleKey || replaceHandle) {
      const key = await platform.persistHandle(file);
      if (key && key !== book.handleKey) {
        const old = book.handleKey;
        book = await repos.books.update(book.id, { handleKey: key });
        // The old place (moved away, or now copied): its kept access isn't needed any more.
        if (old) await platform.forgetHandle(old).catch(() => {});
      }
    }
    return book;
  } finally {
    await doc.loadingTask.destroy();
    platform.closeFile(file);
  }
}
