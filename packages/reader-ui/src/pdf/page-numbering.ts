import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  detectFirstPrintedPage,
  marginNumbers,
  usefulLabels,
  type PageNumbering,
} from '@reader/core';

/** Pages sampled for margin numbers: enough to outvote OCR noise, cheap to read. */
const SAMPLES = 12;

/**
 * The book's printed page numbering (T2.2.7): the PDF's page labels when they say something,
 * else an offset voted from the numbers printed in sampled pages' margins (scans with an OCR
 * layer have them). Text extraction runs in the PDF.js worker; the voting is tiny.
 */
export async function loadPageNumbering(
  doc: PDFDocumentProxy,
  signal: AbortSignal,
): Promise<PageNumbering> {
  const labels = usefulLabels(await doc.getPageLabels().catch(() => null));
  if (labels) return { labels, firstPrintedPage: null };
  const n = doc.numPages;
  if (n < 4) return { labels: null, firstPrintedPage: null };
  // Spread over the body of the book (front matter has roman or no numbers).
  const pages = new Set<number>();
  for (let k = 0; k < SAMPLES; k++) {
    pages.add(Math.min(n - 1, Math.floor(n * (0.1 + (0.8 * k) / (SAMPLES - 1)))));
  }
  const samples: { page: number; numbers: number[] }[] = [];
  for (const page of pages) {
    signal.throwIfAborted();
    const proxy = await doc.getPage(page + 1);
    const content = await proxy.getTextContent();
    const [, y0 = 0, , y1 = 0] = proxy.view;
    const items = content.items.flatMap((it) =>
      'str' in it ? [{ str: it.str, y: (it.transform[5] as number) - y0 }] : [],
    );
    samples.push({ page, numbers: marginNumbers(items, y1 - y0) });
  }
  const first = detectFirstPrintedPage(samples);
  // 0 means the printed numbers are the PDF's own: nothing to align.
  return { labels: null, firstPrintedPage: first !== null && first !== 0 ? first : null };
}
