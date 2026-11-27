/**
 * Printed page numbers (T2.2.7): what the book itself calls a page ("p. 74"), as opposed to the
 * PDF's page index. Pages stay 0-based PDF indices everywhere internally; this only names them.
 *
 * Sources, best first: a manual "printed page 1 is PDF page N" (per book), the PDF's own page
 * labels, then an offset detected from the numbers printed in the page margins (scans with an
 * OCR layer have them).
 */

export interface PageNumbering {
  /** The PDF's page labels, when they say more than the index (see `usefulLabels`). */
  labels: readonly string[] | null;
  /** 0-based PDF index of printed page 1, or null when unknown. */
  firstPrintedPage: number | null;
  /** `firstPrintedPage` was set by the user: it wins over the labels. */
  manual?: boolean;
}

export const NO_NUMBERING: PageNumbering = { labels: null, firstPrintedPage: null };

/** The printed number of a page, or null when it has none (front matter, unknown). */
export function printedPage(page: number, n: PageNumbering): string | null {
  const first = n.firstPrintedPage;
  if (first !== null && (n.manual || !n.labels)) {
    return page >= first ? String(page - first + 1) : null;
  }
  const label = n.labels?.[page];
  return label ? label : null;
}

/** UI text: "p. 74" (printed), "PDF p. 4" (no printed number), "p. 4" (no numbering known). */
export function pageNumberText(page: number, n: PageNumbering): string {
  const p = printedPage(page, n);
  if (p !== null) return `p. ${p}`;
  return n.labels || n.firstPrintedPage !== null ? `PDF p. ${page + 1}` : `p. ${page + 1}`;
}

/** The PDF's labels if they differ from plain 1, 2, 3… anywhere; else null. */
export function usefulLabels(labels: readonly string[] | null): string[] | null {
  if (!labels || labels.length === 0) return null;
  return labels.some((l, i) => l !== String(i + 1)) ? [...labels] : null;
}

/** A text item: its string and baseline y in PDF points (origin at the bottom). */
export interface MarginTextItem {
  str: string;
  y: number;
}

/** Fraction of the page height at the top and bottom where page numbers live. */
const MARGIN = 0.1;

/** Bare numbers (1–4 digits) in the top or bottom margin of a page `height` points tall. */
export function marginNumbers(items: readonly MarginTextItem[], height: number): number[] {
  const out: number[] = [];
  for (const it of items) {
    const s = it.str.trim();
    if (!/^\d{1,4}$/.test(s)) continue;
    if (it.y > height * MARGIN && it.y < height * (1 - MARGIN)) continue;
    out.push(Number(s));
  }
  return out;
}

/**
 * The PDF index of printed page 1, voted from sampled pages' margin numbers: each number `n` on
 * page `p` votes for `p − n + 1`. Needs at least 3 agreeing pages and half of those that had any
 * number (OCR noise and running heads with chapter numbers are outvoted). Null when unsure.
 */
export function detectFirstPrintedPage(
  samples: readonly { page: number; numbers: readonly number[] }[],
): number | null {
  const votes = new Map<number, number>();
  let withNumbers = 0;
  for (const { page, numbers } of samples) {
    if (numbers.length === 0) continue;
    withNumbers++;
    // One vote per page per candidate offset (a number repeated on a page counts once).
    for (const first of new Set(numbers.map((n) => page - n + 1))) {
      votes.set(first, (votes.get(first) ?? 0) + 1);
    }
  }
  let best: number | null = null;
  let bestVotes = 0;
  for (const [first, v] of votes) {
    if (v > bestVotes || (v === bestVotes && best !== null && first < best)) {
      best = first;
      bestVotes = v;
    }
  }
  if (best === null || bestVotes < 3 || bestVotes * 2 < withNumbers) return null;
  return best;
}
