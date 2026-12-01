/** The Notes sidebar tab (T1.3.4): the book's equation notes, by label or most recent first. */
import { compareLabels } from './resolve.ts';

export interface NoteRow {
  label: string;
  text: string;
  updatedAt: number;
  /** The note has handwriting (T2.3.2). */
  handwritten?: boolean;
}

export type NoteOrder = 'label' | 'date';

/** Non-empty notes in the chosen order (a blank note is no note; handwriting alone is one). */
export function sortNotes<T extends NoteRow>(notes: readonly T[], order: NoteOrder): T[] {
  const shown = notes.filter((n) => n.text.trim() !== '' || n.handwritten === true);
  return order === 'label'
    ? shown.sort((a, b) => compareLabels(a.label, b.label))
    : shown.sort((a, b) => b.updatedAt - a.updatedAt || compareLabels(a.label, b.label));
}

/** One line of a note for a list row: whitespace collapsed, cut at a word near `max`. */
export function noteExcerpt(text: string, max = 80): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
