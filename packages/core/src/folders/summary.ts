import type { FolderItemKind } from '../model/records.ts';

const NAMES: [FolderItemKind, string, string][] = [
  ['book', 'book', 'books'],
  ['notebook', 'notebook', 'notebooks'],
  ['image', 'image', 'images'],
  ['file', 'file', 'files'],
];

/** "2 books · 1 notebook" for a folder card (§9.2 "item count"). */
export function folderSummary(kinds: readonly FolderItemKind[]): string {
  const parts = NAMES.flatMap(([kind, one, many]) => {
    const n = kinds.filter((k) => k === kind).length;
    return n === 0 ? [] : [`${n} ${n === 1 ? one : many}`];
  });
  return parts.length > 0 ? parts.join(' · ') : 'Empty';
}
