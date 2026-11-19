/// <reference lib="webworker" />
/**
 * The equation indexer (PLAN.md §3.5, CLAUDE.md "equation indexing always runs in a worker"):
 * page text in, index snapshots out. All detection is core's pure code.
 */
import { BookIndex, buildLines, textRuns, type PdfJsTextItem } from '@reader/core';

export type IndexRequest =
  | { type: 'page'; page: number; items: PdfJsTextItem[]; height: number }
  | { type: 'snapshot'; id: number };

const index = new BookIndex();
const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (e: MessageEvent<IndexRequest>) => {
  const msg = e.data;
  if (msg.type === 'page') {
    index.addPage(msg.page, buildLines(textRuns(msg.items, msg.height)));
  } else {
    scope.postMessage({ type: 'snapshot', id: msg.id, snapshot: index.snapshot() });
  }
};
