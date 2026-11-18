/**
 * Ground truth written next to each synthetic PDF as `<name>.expected.json`.
 * Geometry is in PDF points with the origin at the page's top-left corner, y pointing down
 * (the same space the viewer and the equation engine use). Pages are 0-based.
 */

/** `[x0, y0, x1, y1]`, top-left origin, points. */
export type Box = [x0: number, y0: number, x1: number, y1: number];

export type Section = 'body' | 'exercises' | 'appendix';

export interface ExpectedEquation {
  /** Label text without parentheses, e.g. `4.43`, `4.3a`, `A.1`. */
  label: string;
  page: number;
  side: 'left' | 'right';
  /** The `(label)` glyphs. */
  labelBox: Box;
  /** Every line of the equation plus its label. */
  bbox: Box;
  lineCount: number;
  /** Line (0-based) the label sits on. */
  labelLine: number;
  /** Whether the label was drawn as separate `(`, `4.43`, `)` runs. */
  splitLabel: boolean;
  chapter: string;
  section: Section;
}

export type ReferenceForm = 'paren' | 'range' | 'and' | 'eq' | 'eqs' | 'equation';

export interface ExpectedReference {
  page: number;
  text: string;
  form: ReferenceForm;
  /** Labels referenced. A range lists its two ends (`3.6`, `3.8`). */
  labels: string[];
  /** False when no equation with that label exists, so it must not become a link. */
  inIndex: boolean;
  box: Box;
}

export type DistractorType =
  | 'figure'
  | 'section'
  | 'table'
  | 'chapter'
  | 'example'
  | 'exercise'
  | 'page'
  | 'year'
  | 'item'
  | 'heading-number'
  | 'page-number';

export interface ExpectedDistractor {
  page: number;
  text: string;
  type: DistractorType;
  box: Box;
}

/** One entry of the PDF outline (bookmarks), flattened in document order. */
export interface ExpectedOutlineItem {
  title: string;
  /** Nesting depth, 0 = top level. */
  level: number;
  /** Destination page and the y (top-left points) the /XYZ destination points at. */
  page: number;
  top: number;
}

export interface ExpectedFixture {
  fixture: string;
  generatorVersion: number;
  coordinateSystem: 'pdf-points-top-left';
  pageCount: number;
  pageSize: { width: number; height: number };
  /** The text block equations and prose are laid out in. */
  textBlock: Box;
  equations: ExpectedEquation[];
  references: ExpectedReference[];
  distractors: ExpectedDistractor[];
  outline: ExpectedOutlineItem[];
}
