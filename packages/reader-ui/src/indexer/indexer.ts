import {
  INDEX_VERSION,
  viewportTextItems,
  type IndexSnapshot,
  type LabelOcr,
  type PdfJsTextItem,
} from '@reader/core';
import type { Repositories } from '@reader/storage';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { outwardOrder } from '../book/auto-trim';
import { browserOcrPaths } from '../ocr/assets';
import { createTesseractLabelOcr } from '../ocr/tesseract-label-ocr';
import { loadPdfJs } from '../pdf/open-pdf';
import { createPdfRenderBackend } from '../pdf/pdf-render-backend';
import type { RenderBackend } from '../render/render-scheduler';
import type { IndexRequest, IndexResponse } from './index-worker';

/** Pages around the start that make "the current chapter" (§3.5: its links within ~1 s). */
const NEARBY = 20;
/** Snapshot (and save) every this many pages after the first batch. */
const BATCH = 25;
/** Scanned pages are read at this many device px per point (labels need ~2 px/pt). */
const SCAN_SCALE = 2;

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
 * Whether the book is a scan with an OCR text layer: sample pages paint a full-page image under
 * invisible text (rendering mode 3), which is how OCR layers are stored.
 */
async function isScanned(doc: PDFDocumentProxy, around: number): Promise<boolean> {
  const { OPS } = await loadPdfJs();
  const n = doc.numPages;
  const samples = [...new Set([around, around + 1, around + 2].map((p) => Math.min(n - 1, p)))];
  let votes = 0;
  for (const p of samples) {
    const ops = await (await doc.getPage(p + 1)).getOperatorList();
    const image = ops.fnArray.some(
      (f) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject,
    );
    const invisibleText = ops.fnArray.some(
      (f, i) => f === OPS.setTextRenderingMode && (ops.argsArray[i] as number[] | null)?.[0] === 3,
    );
    if (image && invisibleText) votes++;
  }
  return votes * 2 > samples.length;
}

/**
 * Indexes a book progressively (PLAN.md §3.5): outward from the reader's page, so the chapter
 * being read gets its links first; the rest follows in the background. Text comes from PDF.js
 * (parsed in its worker); detection runs in the indexer worker; results are saved per batch, so
 * reopening a fully indexed book costs nothing. Scanned books also send each page's image (for
 * label blobs and ink boxes) and have unreadable labels OCR'd (T1.2.5b).
 */
export class Indexer {
  private readonly opts: IndexerOptions;
  private readonly worker: Worker;
  private queue: number[];
  private readonly done = new Set<number>();
  private stopped = false;
  private nextId = 0;
  private readonly snapshots = new Map<number, (s: IndexSnapshot) => void>();
  private readonly pageDone = new Map<number, () => void>();
  private backend: RenderBackend | null = null;
  private ocr: Promise<LabelOcr> | null = null;

  constructor(opts: IndexerOptions) {
    this.opts = opts;
    this.queue = outwardOrder(opts.startPage, opts.doc.numPages);
    this.worker = new Worker(new URL('./index-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<IndexResponse>) => void this.onMessage(e.data);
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
      if (await isScanned(doc, this.opts.startPage)) this.backend = createPdfRenderBackend(doc);
      let sinceSnapshot = 0;
      let first = true;
      while (!this.stopped && this.queue.length > 0) {
        const page = this.queue.shift();
        if (page === undefined || this.done.has(page)) continue;
        await this.feed(page);
        if (this.stopped) return;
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
    this.snapshots.clear();
    for (const resolve of this.pageDone.values()) resolve();
    this.pageDone.clear();
    void this.ocr?.then((o) => o.terminate()).catch(() => {});
  }

  private async onMessage(msg: IndexResponse): Promise<void> {
    if (msg.type === 'snapshot') {
      this.snapshots.get(msg.id)?.(msg.snapshot);
      this.snapshots.delete(msg.id);
    } else if (msg.type === 'page-done') {
      this.pageDone.get(msg.page)?.();
      this.pageDone.delete(msg.page);
    } else {
      // Label crops the text layer couldn't read: our OCR, loaded only when first needed.
      try {
        this.ocr ??= createTesseractLabelOcr(browserOcrPaths(document.baseURI));
        const ocr = await this.ocr;
        const texts: string[] = [];
        for (const crop of msg.crops) texts.push(await ocr.recognize(crop));
        if (!this.stopped) this.post({ type: 'ocr-result', page: msg.page, texts });
      } catch (err) {
        // Without OCR the page still gets its clean labels and sequence guesses.
        if (!this.stopped) {
          this.opts.onError?.(err);
          this.post({ type: 'ocr-result', page: msg.page, texts: [] });
        }
      }
    }
  }

  private post(msg: IndexRequest, transfer: Transferable[] = []): void {
    this.worker.postMessage(msg, transfer);
  }

  private async feed(page: number): Promise<void> {
    const proxy = await this.opts.doc.getPage(page + 1);
    const content = await proxy.getTextContent();
    if (this.stopped) return;
    const raw: PdfJsTextItem[] = content.items.flatMap((it) =>
      'str' in it
        ? [{ str: it.str, transform: it.transform as number[], width: it.width, height: it.height }]
        : [],
    );
    // Into the page as shown (its box origin and rotation), like the page images and sizes.
    const viewport = proxy.getViewport({ scale: 1 });
    const items = viewportTextItems(raw, {
      transform: viewport.transform,
      height: viewport.height,
    });
    const height = viewport.height;
    const finished = new Promise<void>((resolve) => this.pageDone.set(page, resolve));
    if (this.backend) {
      const widthPt = viewport.width;
      const width = Math.round(widthPt * SCAN_SCALE);
      const bitmap = await this.backend.render(page, width, new AbortController().signal);
      if (this.stopped) {
        bitmap.close();
        return;
      }
      this.post({ type: 'scan-page', page, items, height, bitmap, scale: width / widthPt }, [
        bitmap,
      ]);
    } else {
      this.post({ type: 'page', page, items, height });
    }
    await finished;
  }

  private snapshot(): Promise<IndexSnapshot> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.snapshots.set(id, resolve);
      this.post({ type: 'snapshot', id });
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
