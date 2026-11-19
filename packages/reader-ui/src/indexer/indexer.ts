import { INDEX_VERSION, type IndexSnapshot, type PdfJsTextItem } from '@reader/core';
import type { Repositories } from '@reader/storage';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { outwardOrder } from '../book/auto-trim';
import type { IndexRequest } from './index-worker';

/** Pages around the start that make "the current chapter" (§3.5: its links within ~1 s). */
const NEARBY = 20;
/** Snapshot (and save) every this many pages after the first batch. */
const BATCH = 25;

export interface IndexerOptions {
  doc: PDFDocumentProxy;
  bookId: string;
  repos: Repositories;
  startPage: number;
  /** A new snapshot of the index (after the nearby pages, then every batch, then complete). */
  onSnapshot: (snapshot: IndexSnapshot, complete: boolean) => void;
  onError?: (err: unknown) => void;
}

/**
 * Indexes a book progressively (PLAN.md §3.5): outward from the reader's page, so the chapter
 * being read gets its links first; the rest follows in the background. Text comes from PDF.js
 * (parsed in its worker); detection runs in the indexer worker; results are saved per batch, so
 * reopening a fully indexed book costs nothing.
 */
export class Indexer {
  private readonly opts: IndexerOptions;
  private readonly worker: Worker;
  private queue: number[];
  private readonly done = new Set<number>();
  private stopped = false;
  private nextId = 0;
  private readonly waiting = new Map<number, (s: IndexSnapshot) => void>();

  constructor(opts: IndexerOptions) {
    this.opts = opts;
    this.queue = outwardOrder(opts.startPage, opts.doc.numPages);
    this.worker = new Worker(new URL('./index-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (
      e: MessageEvent<{ type: 'snapshot'; id: number; snapshot: IndexSnapshot }>,
    ) => {
      this.waiting.get(e.data.id)?.(e.data.snapshot);
      this.waiting.delete(e.data.id);
    };
  }

  /** Runs until the book is indexed or `destroy` is called. */
  async run(): Promise<void> {
    const { repos, bookId, doc } = this.opts;
    try {
      const stored = await repos.equationIndex.getForBook(bookId);
      if (
        stored &&
        stored.indexVersion === INDEX_VERSION &&
        stored.indexedPages.length >= doc.numPages
      ) {
        this.publish(
          {
            entries: stored.entries,
            references: stored.references ?? [],
            style: stored.style as IndexSnapshot['style'],
            indexedPages: stored.indexedPages,
          },
          true,
        );
        return;
      }
      let sinceSnapshot = 0;
      let first = true;
      while (!this.stopped && this.queue.length > 0) {
        const page = this.queue.shift();
        if (page === undefined || this.done.has(page)) continue;
        await this.feed(page);
        this.done.add(page);
        sinceSnapshot++;
        const batchFull = first
          ? this.done.size >= Math.min(NEARBY, doc.numPages)
          : sinceSnapshot >= BATCH;
        if (batchFull && this.queue.length > 0) {
          await this.snapshotAndSave(false);
          sinceSnapshot = 0;
          first = false;
        }
      }
      if (!this.stopped) await this.snapshotAndSave(true);
    } catch (err) {
      if (!this.stopped) this.opts.onError?.(err);
    }
  }

  /** The reader jumped: index around the new page next. */
  jumpTo(page: number): void {
    this.queue = outwardOrder(page, this.opts.doc.numPages).filter((p) => !this.done.has(p));
  }

  destroy(): void {
    this.stopped = true;
    this.queue = [];
    this.worker.terminate();
    this.waiting.clear();
  }

  private async feed(page: number): Promise<void> {
    const proxy = await this.opts.doc.getPage(page + 1);
    const content = await proxy.getTextContent();
    if (this.stopped) return;
    const items: PdfJsTextItem[] = content.items.flatMap((it) =>
      'str' in it
        ? [{ str: it.str, transform: it.transform as number[], width: it.width, height: it.height }]
        : [],
    );
    const msg: IndexRequest = { type: 'page', page, items, height: proxy.view[3] ?? 0 };
    this.worker.postMessage(msg);
  }

  private snapshot(): Promise<IndexSnapshot> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      const msg: IndexRequest = { type: 'snapshot', id };
      this.worker.postMessage(msg);
    });
  }

  private async snapshotAndSave(complete: boolean): Promise<void> {
    const snapshot = await this.snapshot();
    if (this.stopped) return;
    await this.opts.repos.equationIndex.save({
      bookId: this.opts.bookId,
      indexVersion: INDEX_VERSION,
      entries: snapshot.entries,
      references: snapshot.references,
      style: snapshot.style,
      indexedPages: snapshot.indexedPages,
    });
    this.publish(snapshot, complete);
  }

  private publish(snapshot: IndexSnapshot, complete: boolean): void {
    // bench/: links for the reader's chapter are available (§3.5 "within about a second").
    if (performance.getEntriesByName('index-nearby', 'mark').length === 0) {
      performance.mark('index-nearby');
    }
    this.opts.onSnapshot(snapshot, complete);
  }
}
