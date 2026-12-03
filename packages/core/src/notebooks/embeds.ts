import type { Embed, PageSize, Rect } from '../model/records.ts';

/**
 * Equation embeds on notebook pages (§9.3 "drag an equation", T2.5.4): a link back into a book
 * (`bookId + page + bbox`), drawn from that book's render cache when shown. Placed in notebook
 * page points like ink and text.
 */

/** Something from a book going onto a notebook page: an equation (T2.5.4) or a snip (T2.5.5). */
export interface EmbedDrop {
  /** Default 'equation'. */
  kind?: Embed['kind'];
  bookId: string;
  label?: string;
  page: number;
  bbox: Rect;
}

/** An equation dragged out of its window or sheet. */
export type EquationDrop = EmbedDrop & { label: string };

/** Room around the equation, book points (as its crop, `equations/crop.ts`). */
export const EMBED_PAD = 4;
/** Kept clear at the notebook page's edges, points. */
export const EMBED_MARGIN = 12;
/**
 * Notebook points per book point: the size the equation window shows (`CROP_CSS_SCALE`), so an
 * embed reads as well as the window it was dragged from.
 */
export const EMBED_SCALE = 1.5;
/** An embed is never drawn smaller than this (a tiny bbox from a bad index entry). */
const EMBED_MIN = 8;

/**
 * A new embed centered on the drop point: the equation at `EMBED_SCALE`, scaled down to fit the
 * page between margins, kept on the page.
 */
export function placeEmbed(drop: EmbedDrop, size: PageSize, x: number, y: number): Embed {
  const [pw, ph] = size;
  const [x0, y0, x1, y1] = drop.bbox;
  const natW = Math.max(EMBED_MIN, (x1 - x0 + 2 * EMBED_PAD) * EMBED_SCALE);
  const natH = Math.max(EMBED_MIN, (y1 - y0 + 2 * EMBED_PAD) * EMBED_SCALE);
  const fit = Math.min(1, (pw - 2 * EMBED_MARGIN) / natW, (ph - 2 * EMBED_MARGIN) / natH);
  const w = natW * fit;
  const h = natH * fit;
  return {
    kind: drop.kind ?? 'equation',
    bookId: drop.bookId,
    page: drop.page,
    bbox: [x0, y0, x1, y1],
    ...(drop.label !== undefined ? { label: drop.label } : {}),
    x: clamp(x - w / 2, EMBED_MARGIN, pw - EMBED_MARGIN - w),
    y: clamp(y - h / 2, EMBED_MARGIN, ph - EMBED_MARGIN - h),
    w,
    h,
  };
}

export const placeEquationEmbed = placeEmbed;

/** The tag under an embed: `(3.6) · p. 74` (a snip: `p. 74`). */
export function embedTag(embed: Pick<Embed, 'label'>, pageText: string): string {
  return embed.label ? `(${embed.label}) · ${pageText}` : pageText;
}

export function removeEmbedAt(embeds: readonly Embed[], index: number): Embed[] {
  return embeds.filter((_, i) => i !== index);
}

/** Embeds as stored or journaled, validated: bad entries are dropped. */
export function parseEmbeds(value: unknown): Embed[] {
  if (!Array.isArray(value)) return [];
  const out: Embed[] = [];
  for (const v of value as unknown[]) {
    if (typeof v !== 'object' || v === null) continue;
    const r = v as Record<string, unknown>;
    if (r.kind !== 'equation' && r.kind !== 'snip') continue;
    if (typeof r.bookId !== 'string' || !isIndex(r.page)) continue;
    const box = [r.x, r.y, r.w, r.h];
    if (!box.every(isFinite)) continue;
    if (!Array.isArray(r.bbox) || r.bbox.length !== 4 || !r.bbox.every(isFinite)) continue;
    const [b0, b1, b2, b3] = r.bbox as number[];
    out.push({
      kind: r.kind,
      bookId: r.bookId,
      page: r.page as number,
      bbox: [b0 ?? 0, b1 ?? 0, b2 ?? 0, b3 ?? 0],
      ...(typeof r.label === 'string' ? { label: r.label } : {}),
      x: r.x as number,
      y: r.y as number,
      w: Math.max(EMBED_MIN, r.w as number),
      h: Math.max(EMBED_MIN, r.h as number),
    });
  }
  return out;
}

const isFinite = (n: unknown): boolean => typeof n === 'number' && Number.isFinite(n);
const isIndex = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 0;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}
