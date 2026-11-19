/// <reference lib="webworker" />
/**
 * The equation indexer (PLAN.md §3.5, CLAUDE.md "equation indexing always runs in a worker"):
 * page text (and, for scans, the page image) in, index snapshots out. Detection is core's pure
 * code; label OCR is requested from the client, which owns the OCR engine.
 */
import {
  BookIndex,
  blobCrop,
  buildLines,
  grayFromRgba,
  prepareScanPage,
  textRuns,
  type LabelSide,
  type PdfJsTextItem,
  type ScanBlob,
} from '@reader/core';

export type IndexRequest =
  | { type: 'page'; page: number; items: PdfJsTextItem[]; height: number }
  | {
      type: 'scan-page';
      page: number;
      items: PdfJsTextItem[];
      height: number;
      bitmap: ImageBitmap;
      /** Device px per point of the bitmap. */
      scale: number;
    }
  | { type: 'ocr-result'; page: number; texts: string[] }
  | { type: 'snapshot'; id: number };

export type IndexResponse =
  | { type: 'snapshot'; id: number; snapshot: ReturnType<BookIndex['snapshot']> }
  | { type: 'ocr'; page: number; crops: Uint8Array[] }
  | { type: 'page-done'; page: number };

const index = new BookIndex();
const scope = self as unknown as DedicatedWorkerGlobalScope;
const reply = (msg: IndexResponse, transfer: Transferable[] = []) =>
  scope.postMessage(msg, transfer);

/** Scanned pages waiting for OCR of some of their label crops. */
const waitingOcr = new Map<
  number,
  { lines: ReturnType<typeof buildLines>; blobs: ScanBlob[]; needs: number[] }
>();

/** Label side, re-learned while the book's style is still forming (it's cheap to keep stable). */
let side: LabelSide = 'right';
let pagesSinceSide = Infinity;

function grayOf(bitmap: ImageBitmap) {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(bitmap, 0, 0);
  const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return grayFromRgba(data, bitmap.width, bitmap.height);
}

scope.onmessage = (e: MessageEvent<IndexRequest>) => {
  const msg = e.data;
  switch (msg.type) {
    case 'page':
      index.addPage(msg.page, buildLines(textRuns(msg.items, msg.height)));
      reply({ type: 'page-done', page: msg.page });
      break;
    case 'scan-page': {
      const lines = buildLines(textRuns(msg.items, msg.height));
      if (pagesSinceSide >= 20 || index.size < 40) {
        side = index.currentSide();
        pagesSinceSide = 0;
      }
      pagesSinceSide++;
      let blobs: ScanBlob[];
      const crops: Uint8Array[] = [];
      const needs: number[] = [];
      try {
        const img = grayOf(msg.bitmap);
        blobs = prepareScanPage(img, lines, { scale: msg.scale, side })?.blobs ?? [];
        blobs.forEach((b, i) => {
          if (b.text) return; // the text layer already has it right
          needs.push(i);
          crops.push(blobCrop(img, b.box, msg.scale));
        });
      } finally {
        msg.bitmap.close();
      }
      if (needs.length === 0) {
        index.addScanPage(msg.page, lines, blobs);
        reply({ type: 'page-done', page: msg.page });
      } else {
        waitingOcr.set(msg.page, { lines, blobs, needs });
        reply(
          { type: 'ocr', page: msg.page, crops },
          crops.map((c) => c.buffer as ArrayBuffer),
        );
      }
      break;
    }
    case 'ocr-result': {
      const w = waitingOcr.get(msg.page);
      if (!w) break;
      waitingOcr.delete(msg.page);
      w.needs.forEach((blobIndex, i) => {
        const blob = w.blobs[blobIndex];
        if (blob) blob.ocr = msg.texts[i] ?? null;
      });
      index.addScanPage(msg.page, w.lines, w.blobs);
      reply({ type: 'page-done', page: msg.page });
      break;
    }
    case 'snapshot':
      reply({ type: 'snapshot', id: msg.id, snapshot: index.snapshot() });
      break;
  }
};
