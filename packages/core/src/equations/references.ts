/**
 * Equation references in running text (PLAN.md §3.3, T1.2.4):
 *   (3.6) · (3.6)–(3.8) · (3.6) and (3.7) · Eq. 3.6 · Eqs. (3.6) · Equation (3.6)
 * Skipped after Fig./Figure, Section, Table, Chapter, Example, Exercise, page. A reference only
 * becomes a link when its label is in the index (`linkable`).
 */
import type { Rect } from '../model/records.ts';
import { charX, type Line, type Segment } from './lines.ts';

export type ReferenceForm = 'paren' | 'range' | 'and' | 'eq' | 'eqs' | 'equation';

export interface ReferenceSpan {
  label: string;
  /** Clickable area, PDF points, top-left origin. */
  rect: Rect;
}

export interface Reference {
  page: number;
  text: string;
  form: ReferenceForm;
  /** Labels referenced; a range lists its two ends. */
  labels: string[];
  /** The whole reference text. */
  box: Rect;
  /** One clickable span per label (one span over the whole text for a single `Eq. 3.6`). */
  spans: ReferenceSpan[];
}

const NUM = String.raw`(?:\d+|[A-Z])(?:\.\d+)+[a-z]?`;
const PAREN = String.raw`\(\s*${NUM}\s*\)`;
const ONE = String.raw`(?:${PAREN}|${NUM})`;
const DASH = String.raw`\s*(?:[–—-]|to)\s*`;
/** Longest forms first, so `(3.6)–(3.8)` isn't read as two references. */
const PATTERN = new RegExp(
  [
    // No word boundary before `Eq.`: justified lines squeeze spaces until runs join
    // ("followingEq. (3.1)"); a capital E not preceded by another capital is distinctive enough.
    String.raw`(?<eq>(?<![A-Z])(?:Eqs?\.|Equations?)\s*${ONE}(?:${DASH}${ONE}|\s*(?:,|and)\s*${ONE})*)`,
    String.raw`(?<range>${PAREN}${DASH}${PAREN})`,
    String.raw`(?<and>${PAREN}\s+and\s+${PAREN})`,
    String.raw`(?<paren>${PAREN})`,
  ].join('|'),
  'g',
);
const LABEL_IN = new RegExp(String.raw`\(?\s*(${NUM})\s*\)?`, 'g');
/** Words that make a following number something else (a figure, a section, …). */
const EXCLUDED_BEFORE =
  /(?:\bFig\.|\bFigs?\b|\bFigures?|\bSections?|\bTables?|\bChapters?|\bExamples?|\bExercises?|\bpages?|\bpp?\.)\s*$/i;

function overlaps(a: Rect, b: Rect): boolean {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}

function rectOf(line: Line, seg: Segment, from: number, to: number): Rect {
  return [charX(seg, from), line.top, charX(seg, to), line.bottom];
}

/**
 * References on one page. `definitions`: label boxes of equations defined on this page; text
 * there is a definition, not a reference.
 */
export function findReferences(
  page: number,
  lines: readonly Line[],
  definitions: readonly Rect[] = [],
): Reference[] {
  const out: Reference[] = [];
  for (const line of lines) {
    for (const seg of line.segments) {
      for (const m of seg.text.matchAll(PATTERN)) {
        const start = m.index;
        const text = m[0];
        const end = start + text.length;
        const g = m.groups ?? {};
        const form: ReferenceForm = g.eq
          ? /^Equations?/.test(text)
            ? 'equation'
            : /^Eqs\./.test(text)
              ? 'eqs'
              : 'eq'
          : g.range
            ? 'range'
            : g.and
              ? 'and'
              : 'paren';
        if (form === 'paren' || form === 'range' || form === 'and') {
          // "Fig. (3.6)", "Section (3.6)": the words before may sit in an earlier segment.
          const before = `${line.segments
            .slice(0, line.segments.indexOf(seg))
            .map((s) => s.text)
            .join(' ')} ${seg.text.slice(0, start)}`;
          if (EXCLUDED_BEFORE.test(before)) continue;
        }
        const box = rectOf(line, seg, start, end);
        if (definitions.some((d) => overlaps(d, box))) continue;
        const parts = [...text.matchAll(LABEL_IN)].filter((p) => p[1]);
        // `Eq.` itself would match nothing; labels come from the numbers.
        const labels = parts.map((p) => p[1] ?? '');
        if (labels.length === 0) continue;
        const spans: ReferenceSpan[] =
          labels.length === 1
            ? [{ label: labels[0] ?? '', rect: box }]
            : parts.map((p) => ({
                label: p[1] ?? '',
                rect: rectOf(line, seg, start + p.index, start + p.index + p[0].trim().length),
              }));
        out.push({ page, text, form, labels, box, spans });
      }
    }
  }
  return out;
}

/** Keeps only the spans whose label exists (§3.3: a reference becomes a link only then). */
export function linkable(refs: readonly Reference[], known: ReadonlySet<string>): Reference[] {
  return refs.flatMap((r) => {
    const spans = r.spans.filter((s) => known.has(s.label));
    return spans.length ? [{ ...r, spans }] : [];
  });
}
