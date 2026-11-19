import { BookWriter, type EquationSpec, type Seg, type Token } from './book-writer.ts';
import type { DistractorType, ExpectedFixture, ReferenceForm } from './types.ts';

export interface FixtureCase {
  name: string;
  build(): Promise<{ pdf: Uint8Array; expected: ExpectedFixture }>;
}

// ---------- token helpers ----------

function ref(
  text: string,
  form: ReferenceForm,
  labels: string[],
  opts: { pieces?: string[]; inIndex?: boolean } = {},
): Token {
  const tag = { kind: 'ref' as const, form, labels, inIndex: opts.inIndex ?? true };
  return opts.pieces ? { text, tag, pieces: opts.pieces } : { text, tag };
}

/** `(3.6)` drawn as `(`, `3.6`, `)` runs, the way many real PDFs split it. */
const splitRef = (label: string, inIndex = true): Token =>
  ref(`(${label})`, 'paren', [label], { pieces: ['(', label, ')'], inIndex });
const parenRef = (label: string, inIndex = true): Token =>
  ref(`(${label})`, 'paren', [label], { inIndex });

const dis = (text: string, type: DistractorType): Token => ({
  text,
  tag: { kind: 'distractor', type },
});

function eq(w: BookWriter, label: string, lineCount = 1, extra: Partial<EquationSpec> = {}) {
  const lines: Seg[][] = Array.from({ length: lineCount }, () => w.mathLine());
  return w.equation({ label, lines, ...extra });
}

// ---------- cases ----------

/** Right-labeled equations: single/multi-line, split/unsplit labels, suffixes, appendix labels. */
async function rightLabels() {
  const w = await BookWriter.create('right-labels', { seed: 41 });
  w.chapter = '4';
  w.heading('Velocity propagation', '4.5');
  w.filler(5);
  eq(w, '4.41');
  w.filler(3);
  eq(w, '4.42', 1, { splitLabel: false });
  w.filler(4);
  eq(w, '4.43', 3, { labelLine: 1 }); // label centered on a 3-line block
  w.filler(2);
  eq(w, '4.44', 2); // label on the last line
  w.filler(3);
  eq(w, '4.45', 4, { labelLine: 0 }); // label on the first line
  w.filler(4);
  eq(w, '4.46a');
  eq(w, '4.46b'); // back-to-back equations, small gap between them
  w.filler(6);
  for (let i = 47; i <= 60; i++) {
    eq(w, `4.${i}`, 1 + (i % 3), { splitLabel: i % 2 === 0 });
    w.filler(2 + (i % 4));
  }
  w.newPage();
  w.chapter = 'A';
  w.section = 'appendix';
  w.heading('Appendix A: Trigonometric identities');
  w.filler(3);
  eq(w, 'A.1');
  w.filler(2);
  eq(w, 'A.2', 2);
  w.filler(2);
  eq(w, 'A.10');
  return w.save();
}

/** The same shapes with labels at the left margin. */
async function leftLabels() {
  const w = await BookWriter.create('left-labels', { seed: 2 });
  w.chapter = '2';
  w.heading('Spatial descriptions', '2.3');
  w.filler(4);
  for (let i = 1; i <= 24; i++) {
    eq(w, `2.${i}`, 1 + (i % 3), { side: 'left', splitLabel: i % 2 === 1 });
    w.filler(2 + (i % 3));
  }
  return w.save();
}

/** Every reference form from PLAN.md §3.3, forward and backward, plus references to unknown labels. */
async function references() {
  const w = await BookWriter.create('references', { seed: 3 });
  w.chapter = '3';
  w.heading('Manipulator kinematics', '3.4');
  w.paragraph([w.words(20), 'as we will see in', parenRef('3.6'), 'and later', w.words(12)]);
  for (let i = 1; i <= 5; i++) {
    eq(w, `3.${i}`, 1 + (i % 2));
    w.filler(2);
  }
  w.paragraph([
    'Substituting',
    splitRef('3.2'),
    'into',
    parenRef('3.4'),
    w.words(14),
    'see Eq.',
    w.words(3),
    ref('Eq. 3.1', 'eq', ['3.1']),
    w.words(10),
    'with',
    ref('Eq. (3.3)', 'eq', ['3.3']),
    'gives',
    w.words(8),
  ]);
  eq(w, '3.6', 2);
  eq(w, '3.7');
  eq(w, '3.8', 3, { labelLine: 1 });
  w.paragraph([
    w.words(9),
    'combining',
    ref('(3.6)–(3.8)', 'range', ['3.6', '3.8']),
    w.words(11),
    'and from',
    ref('(3.6) and (3.7)', 'and', ['3.6', '3.7']),
    w.words(7),
    'using',
    ref('Eqs. (3.4)', 'eqs', ['3.4']),
    'and',
    ref('Equation (3.5)', 'equation', ['3.5']),
    w.words(12),
  ]);
  w.paragraph([
    w.words(16),
    'compare with the treatment in',
    parenRef('3.42', false),
    'and',
    ref('Eq. 7.12', 'eq', ['7.12'], { inIndex: false }),
    'in a later chapter',
    w.words(10),
    ref('Eqs. (3.7)–(3.8)', 'eqs', ['3.7', '3.8']),
    w.words(6),
  ]);
  w.filler(6);
  w.paragraph([w.words(14), 'recall', splitRef('3.1'), w.words(18), splitRef('3.8'), w.words(4)]);
  return w.save();
}

/** Look-alikes that must never become labels or links, next to real equations with the same numbers. */
async function distractors() {
  const w = await BookWriter.create('distractors', { seed: 4 });
  w.chapter = '3';
  w.heading('Inverse kinematics', '3.6');
  w.filler(3);
  eq(w, '3.6');
  w.paragraph([
    w.words(8),
    'as shown in',
    dis('Fig. 3.6', 'figure'),
    w.words(6),
    dis('Figure 3.6', 'figure'),
    'and',
    dis('Section 3.6', 'section'),
    w.words(9),
    'listed in',
    dis('Table 3.6', 'table'),
    w.words(5),
    'from',
    dis('Chapter 3', 'chapter'),
    w.words(7),
    'see',
    dis('Example 3.6', 'example'),
    'and',
    dis('Exercise 3.6', 'exercise'),
    'on',
    dis('page 36', 'page'),
    w.words(8),
  ]);
  w.paragraph([
    'Adversarial forms with parentheses:',
    dis('Fig. (3.6)', 'figure'),
    w.words(4),
    dis('Section (3.6)', 'section'),
    w.words(4),
    dis('Exercise (3.6)', 'exercise'),
    w.words(6),
    'first published',
    dis('(1998)', 'year'),
    w.words(5),
    'in case',
    dis('(a)', 'item'),
    'or',
    dis('(b)', 'item'),
    w.words(9),
  ]);
  // A real reference right among them, so a detector that drops everything still fails.
  w.paragraph([w.words(6), 'by', parenRef('3.6'), w.words(10)]);
  w.filler(3);
  w.rightAlignedNonLabel('(i) the arm is in a singular configuration', '(a)', 'item');
  w.rightAlignedNonLabel('(ii) the target is outside the workspace', '(b)', 'item');
  w.filler(2);
  w.rightAlignedNonLabel('Paul, R. Robot Manipulators, MIT Press', '(1981)', 'year');
  w.rightAlignedNonLabel('Pieper, D. The Kinematics of Manipulators', '(1968)', 'year');
  w.filler(3);
  eq(w, '3.7', 2);
  return w.save();
}

/** Chapter equations re-numbered from 1 in the exercises section, then a new chapter. */
async function exercisesDuplicates() {
  const w = await BookWriter.create('exercises-duplicates', { seed: 5 });
  w.chapter = '3';
  w.heading('Chapter 3 body', '3.1');
  w.filler(3);
  for (let i = 1; i <= 4; i++) {
    eq(w, `3.${i}`, 1 + (i % 2));
    w.filler(2);
  }
  w.paragraph([w.words(10), 'from', parenRef('3.2'), w.words(8)]);
  w.newPage();
  w.section = 'exercises';
  w.heading('Exercises');
  w.paragraph([dis('3.1', 'exercise'), w.words(14)]);
  eq(w, '3.1'); // duplicate of the body's (3.1)
  w.paragraph([w.words(8), 'show that', parenRef('3.1'), 'holds', w.words(6)]);
  w.paragraph([dis('3.2', 'exercise'), w.words(12)]);
  eq(w, '3.2', 2); // duplicate of the body's (3.2)
  // One "and" reference (§3.3 form), as in the references case, not two separate ones.
  w.paragraph([w.words(5), 'using', ref('(3.2) and (3.4)', 'and', ['3.2', '3.4']), w.words(6)]);
  w.newPage();
  w.chapter = '4';
  w.section = 'body';
  w.heading('Chapter 4 body', '4.1');
  w.filler(3);
  eq(w, '4.1');
  w.paragraph([w.words(10), 'unlike', parenRef('3.1'), 'from the previous chapter', w.words(5)]);
  return w.save();
}

export const LONG_BOOK_PAGES = 1000;
const PAGES_PER_CHAPTER = 40;

/**
 * A 1,000-page book for benchmarks. Each page is laid out explicitly with content that always
 * fits, so the page count is exact.
 */
async function longBook() {
  const w = await BookWriter.create('long-book', { seed: 1000 });
  const labelsByChapter = new Map<number, number>();
  for (let p = 0; p < LONG_BOOK_PAGES; p++) {
    w.newPage();
    const chapter = Math.floor(p / PAGES_PER_CHAPTER) + 1;
    w.chapter = String(chapter);
    if (p % PAGES_PER_CHAPTER === 0) {
      w.outlineEntry(`Chapter ${chapter}`, 0);
      w.heading(`Chapter ${chapter}`, String(chapter));
    }
    // Two outline-only sections per chapter (no visible heading needed for navigation tests).
    const inChapter = p % PAGES_PER_CHAPTER;
    if (inChapter === 10 || inChapter === 25) {
      w.outlineEntry(`Section ${chapter}.${inChapter === 10 ? 1 : 2}`, 1, w.geometry.marginTop);
    }
    const next = () => {
      const n = (labelsByChapter.get(chapter) ?? 0) + 1;
      labelsByChapter.set(chapter, n);
      return `${chapter}.${n}`;
    };
    w.filler(4 + Math.floor(w.random() * 3));
    const first = next();
    eq(w, first, 1 + Math.floor(w.random() * 3));
    const prevChapterRef =
      chapter > 1 ? [ref(`Eq. (${chapter - 1}.1)`, 'eq', [`${chapter - 1}.1`])] : [];
    w.paragraph([w.words(18), 'from', splitRef(first), w.words(12), ...prevChapterRef, w.words(9)]);
    const second = next();
    eq(w, second, 1 + Math.floor(w.random() * 2), { side: 'right' });
    w.filler(3 + Math.floor(w.random() * 3));
    if (w.currentPage !== p) throw new Error(`long-book page ${p} overflowed`);
  }
  return w.save();
}

export const CASES: FixtureCase[] = [
  { name: 'right-labels', build: rightLabels },
  { name: 'left-labels', build: leftLabels },
  { name: 'references', build: references },
  { name: 'distractors', build: distractors },
  { name: 'exercises-duplicates', build: exercisesDuplicates },
  { name: 'long-book', build: longBook },
];
