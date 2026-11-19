/**
 * Naming equation labels found on scans (PLAN.md §3.2 step 6). A label blob found in the page
 * image gets its name from, in order of trust:
 *   1. a clean label in the PDF's own text layer at that spot,
 *   2. OCR of the blob's crop, if it fits the numbering sequence,
 *   3. the numbering sequence itself (previous label + 1), if consistent with the next one.
 */

export interface ParsedLabel {
  /** Chapter part: digits or an appendix letter, e.g. `4` or `A`. */
  chapter: string;
  number: number;
  /** Optional letter suffix, e.g. `a` in `(4.43a)`. */
  suffix: string;
}

const LABEL = /^\(?\s*(\d+|[A-Z])\s*\.\s*(\d+)\s*([a-z]?)\s*\)?$/;

/** `4.43`, `(4.43)`, `( 4.43 )`, `4.43a` → parsed; anything else → null. */
export function parseLabel(text: string): ParsedLabel | null {
  const m = LABEL.exec(text.trim());
  if (!m?.[1] || !m[2]) return null;
  return { chapter: m[1], number: Number(m[2]), suffix: m[3] ?? '' };
}

export function formatLabel(l: ParsedLabel): string {
  return `${l.chapter}.${l.number}${l.suffix}`;
}

/**
 * Reads OCR (or garbled text-layer) output as a label. When the dot was lost (`243`, `(243)`),
 * restores it after the expected chapter prefix (`2` → `2.43`). Returns null if it can't.
 */
export function labelFromOcr(text: string, expectedChapter?: string): ParsedLabel | null {
  const direct = parseLabel(text);
  if (direct) return direct;
  const digits = /^\(?\s*(\d+)\s*\)?$/.exec(text.trim())?.[1];
  if (!digits || !expectedChapter || !/^\d+$/.test(expectedChapter)) return null;
  if (!digits.startsWith(expectedChapter) || digits.length === expectedChapter.length) return null;
  return {
    chapter: expectedChapter,
    number: Number(digits.slice(expectedChapter.length)),
    suffix: '',
  };
}

/** Strict order of labels within a chapter; null when chapters differ (not comparable). */
function compare(a: ParsedLabel, b: ParsedLabel): number | null {
  if (a.chapter !== b.chapter) return null;
  return a.number - b.number || a.suffix.localeCompare(b.suffix);
}

/** Same chapter but not increasing: the numbering starts over between `prev` and `next`. */
function restarts(prev: ParsedLabel | null, next: ParsedLabel | null): boolean {
  if (!prev || !next) return false;
  const c = compare(next, prev);
  return c !== null && c <= 0;
}

export type LabelSource = 'text' | 'garbled' | 'ocr' | 'sequence';

export interface LabelEvidence {
  /** Clean label read from the text layer at the blob, if any. */
  text?: string | null;
  /** Raw OCR output for the blob's crop, if OCR ran. */
  ocr?: string | null;
  /**
   * A scan's own OCR layer reading at a label position that isn't a clean label: parentheses
   * and/or the dot lost (`243`, `2.44`). Accepted only when it fits the numbering, never guessed.
   */
  garbled?: string | null;
}

export interface NamedLabel {
  label: string;
  source: LabelSource;
  /**
   * 1 = clean text layer, 0.9 = our OCR fitting the sequence, 0.8 = a garbled text-layer reading
   * fitting it, 0.6 = inferred from the sequence.
   */
  confidence: number;
}

export const LABEL_CONFIDENCE: Readonly<Record<LabelSource, number>> = {
  text: 1,
  ocr: 0.9,
  garbled: 0.8,
  sequence: 0.6,
};

/**
 * Names label blobs given in reading order (page, then top to bottom). Unnamed entries are
 * null: better no link than a wrong one. Pure; no I/O.
 */
export function nameLabels(blobs: readonly LabelEvidence[]): (NamedLabel | null)[] {
  // Pass 1: clean text-layer labels (with both parentheses) are the anchors.
  const anchors: (ParsedLabel | null)[] = blobs.map((b) =>
    b.text && /^\(.*\)$/.test(b.text.trim()) ? parseLabel(b.text) : null,
  );
  /**
   * Whether a blob may be named from the sequence: no OCR reading at all, or a reading shaped
   * like a label (parenthesis + dot) that was out of order, i.e. a misread digit. A confident
   * reading that isn't a label, like a year `(1981)` or a heading number `4.2`, rules it out.
   */
  const sequenceOk: boolean[] = blobs.map((b) => {
    // A garbled text reading isn't a confirmed label (no blob saw ink there): never guess it.
    if (b.garbled && !b.ocr) return false;
    const read = b.ocr?.trim();
    if (!read) return true;
    return /[()]/.test(read) && parseLabel(read) !== null;
  });

  const prevAnchor = (i: number): ParsedLabel | null => {
    for (let j = i - 1; j >= 0; j--) if (anchors[j]) return anchors[j] ?? null;
    return null;
  };
  const nextAnchor = (i: number): ParsedLabel | null => {
    for (let j = i + 1; j < anchors.length; j++) if (anchors[j]) return anchors[j] ?? null;
    return null;
  };
  /** Fits strictly between its known neighbours (a different chapter on one side is fine). */
  const fits = (l: ParsedLabel, prev: ParsedLabel | null, next: ParsedLabel | null): boolean => {
    if (!prev && !next) return false; // nothing to check against: don't trust a lone reading
    const afterPrev = prev ? (compare(l, prev) ?? 1) > 0 : true;
    const beforeNext = next ? (compare(next, l) ?? 1) > 0 : true;
    if (restarts(prev, next)) {
      // Numbering restarts between the neighbours (e.g. an exercises section, §3.4): the label
      // continues one side or the other, so fitting one side in the same chapter is enough.
      return (
        (prev?.chapter === l.chapter && afterPrev) || (next?.chapter === l.chapter && beforeNext)
      );
    }
    const sameChapterAsOne = [prev, next].some((n) => n && n.chapter === l.chapter);
    return afterPrev && beforeNext && sameChapterAsOne;
  };

  const out: (NamedLabel | null)[] = blobs.map((_, i) => {
    const a = anchors[i];
    return a ? { label: formatLabel(a), source: 'text', confidence: LABEL_CONFIDENCE.text } : null;
  });

  // Pass 2: OCR, checked against the anchors around it. Accepted readings become anchors too, so
  // a run of several garbled labels is resolved left to right.
  blobs.forEach((b, i) => {
    // Labels always have parentheses, and the OCR reads them reliably; a reading without any is
    // something else (a section heading number like `4.2`).
    if (out[i] || !b.ocr || !/[()]/.test(b.ocr)) return;
    const prev = prevAnchor(i);
    const next = nextAnchor(i);
    const l = labelFromOcr(b.ocr, prev?.chapter ?? next?.chapter);
    if (l && fits(l, prev, next)) {
      anchors[i] = l;
      out[i] = { label: formatLabel(l), source: 'ocr', confidence: LABEL_CONFIDENCE.ocr };
    }
  });

  // Pass 2b: garbled text-layer readings. Parentheses are often what the scan's OCR lost, so they
  // aren't required; the dot is restored after the chapter, and the result must fit.
  blobs.forEach((b, i) => {
    if (out[i] || !b.garbled) return;
    const prev = prevAnchor(i);
    const next = nextAnchor(i);
    const l = labelFromOcr(b.garbled, prev?.chapter ?? next?.chapter);
    if (l && fits(l, prev, next)) {
      anchors[i] = l;
      out[i] = { label: formatLabel(l), source: 'garbled', confidence: LABEL_CONFIDENCE.garbled };
    }
  });

  // Pass 3: sequence. Count label-like blobs since the previous anchor (rejected ones, e.g. a
  // year, don't take a number) and require the guess to stay below the next anchor.
  blobs.forEach((_, i) => {
    if (out[i] || !sequenceOk[i]) return;
    let j = i - 1;
    let steps = 1;
    while (j >= 0 && !anchors[j]) {
      if (sequenceOk[j]) steps++;
      j--;
    }
    const prev = j >= 0 ? anchors[j] : null;
    if (!prev) return;
    const guess: ParsedLabel = { chapter: prev.chapter, number: prev.number + steps, suffix: '' };
    const next = nextAnchor(i);
    if (
      next &&
      !restarts(prev, next) &&
      next.chapter === guess.chapter &&
      (compare(guess, next) ?? 0) >= 0
    ) {
      return;
    }
    out[i] = {
      label: formatLabel(guess),
      source: 'sequence',
      confidence: LABEL_CONFIDENCE.sequence,
    };
  });

  return out;
}
