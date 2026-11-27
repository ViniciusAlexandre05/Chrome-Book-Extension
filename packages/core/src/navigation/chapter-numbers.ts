/**
 * Chapter numbers for the Contents tab (T2.2.8): "1 – Introduction", "2 – Statistical Learning".
 * Many PDF outlines carry bare chapter titles; the book numbers them, so the reader should too.
 *
 * Chapters are the top-level entries, or the entries inside "Part …" entries. Front and back
 * matter (preface, contents, index, appendices…) stay unnumbered, and a title that already
 * starts with a number ("1 Introduction", "Chapter 2") is left alone and sets the count.
 */

export interface OutlineTitles {
  title: string;
  items: readonly OutlineTitles[];
}

/** The number to show before an entry (null = none), mirroring the outline's shape. */
export interface ChapterNumber {
  number: number | null;
  items: ChapterNumber[];
}

/** Unnumbered sections, normalized (lowercase, no accents), in English and Portuguese. */
const UNNUMBERED = [
  'cover',
  'title',
  'title page',
  'half title',
  'copyright',
  'dedication',
  'epigraph',
  'preface',
  'foreword',
  'prologue',
  'acknowledgments',
  'acknowledgements',
  'about the author',
  'about the authors',
  'contents',
  'table of contents',
  'brief contents',
  'list of figures',
  'list of tables',
  'notation',
  'symbols',
  'abbreviations',
  'introduction to the reader',
  'bibliography',
  'references',
  'index',
  'subject index',
  'author index',
  'glossary',
  'epilogue',
  'afterword',
  'notes',
  'solutions',
  'answers',
  'capa',
  'sumario',
  'prefacio',
  'agradecimentos',
  'apresentacao',
  'referencias',
  'bibliografia',
  'indice',
  'indice remissivo',
  'glossario',
];
const UNNUMBERED_PREFIX = /^(appendix|appendices|apendice|anexo|part\b|parte\b)/;
const PART = /^(part|parte)\b/;
/** "1 Intro", "1. Intro", "1 - Intro", "Chapter 2", "Capítulo 3", "IV. Title". */
const NUMBERED = /^(?:(?:chapter|cap[ií]tulo|cap\.)\s*)?(\d+)\b|^([ivxlc]+)[.)\s]/i;

function normalize(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[.:\s]+$/, '')
    .trim();
}

export function numberChapters(nodes: readonly OutlineTitles[]): ChapterNumber[] {
  let count = 0;
  const chapter = (node: OutlineTitles): ChapterNumber => {
    const items = node.items.map(() => ({ number: null, items: [] }));
    const t = normalize(node.title);
    const own = NUMBERED.exec(node.title.trim());
    if (own) {
      const n = own[1] ? Number(own[1]) : null;
      if (n !== null) count = n; // the book's own numbering sets the count
      return { number: null, items };
    }
    if (UNNUMBERED.includes(t) || UNNUMBERED_PREFIX.test(t)) return { number: null, items };
    return { number: ++count, items };
  };
  return nodes.map((node) =>
    PART.test(normalize(node.title))
      ? { number: null, items: node.items.map(chapter) }
      : chapter(node),
  );
}
