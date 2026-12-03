import {
  BUNDLE_FORMAT_VERSION,
  type BundleFile,
  type BundleTable,
  type OpenFileOptions,
  type Platform,
  type StoredFile,
} from '@reader/core';
import {
  exportTables,
  importTables,
  newStoredFiles,
  type ImportSummary,
  type Repositories,
} from '@reader/storage';
import { bundleFromFile, bundleToFile } from './bundle-file';

export const BUNDLE_FILE_OPTIONS: OpenFileOptions = {
  description: 'Reader data',
  mimeTypes: ['application/gzip', 'application/octet-stream'],
  extensions: ['.bookdata'],
};

export const BUNDLE_MIME = 'application/gzip';

interface Deps {
  platform: Platform;
  repos: Repositories;
}

/**
 * "Export data" (§8, T2.6.1c): every note, ink page, marker, crop fix, folder, notebook and the
 * folders' images and files, as one `.bookdata` file. PDFs stay behind: books are big and
 * usually on both devices already.
 */
export async function exportData(
  { platform, repos }: Deps,
  now = new Date(),
): Promise<{ name: string; bytes: Uint8Array<ArrayBuffer> }> {
  const { tables, unknownTables } = await exportTables(repos.db);
  const files: BundleFile[] = [];
  for (const f of (tables.storedFiles ?? []) as StoredFile[]) {
    if (f.deleted || !platform.openStored) continue;
    const opened = await platform.openStored(f.storageKey, { name: f.name, mimeType: f.mime });
    if (!opened) continue; // gone from storage: its record still travels
    try {
      files.push({ id: f.id, bytes: await platform.readRange(opened, 0, opened.size) });
    } finally {
      platform.closeFile(opened);
    }
  }
  const bytes = await bundleToFile({
    formatVersion: BUNDLE_FORMAT_VERSION,
    createdAt: now.getTime(),
    tables,
    unknownTables,
    files,
  });
  const day = now.toISOString().slice(0, 10);
  return { name: `reader-data-${day}.bookdata`, bytes };
}

export interface ImportResult extends ImportSummary {
  /** Images and files whose bytes couldn't be stored here. */
  filesFailed: number;
}

/**
 * "Import data": merges a `.bookdata` file into this device's data (the newest version of each
 * record wins, core `mergeBundle`). The folders' images and files it brings are stored first,
 * so their records point at this device's copies.
 */
export async function importData(
  bytes: Uint8Array,
  { platform, repos }: Deps,
): Promise<ImportResult> {
  const bundle = await bundleFromFile(bytes);
  let filesFailed = 0;
  const byId = new Map(bundle.files.map((f) => [f.id, f.bytes]));
  for (const row of await newStoredFiles(repos.db, bundle.tables)) {
    const data = byId.get(row.id);
    try {
      if (!data || !platform.storeFile) throw new Error('no bytes or no storage');
      const opened = await platform.adoptFile({
        file: new File([data as Uint8Array<ArrayBuffer>], row.name, { type: row.mime }),
      });
      try {
        const stored = await platform.storeFile(opened);
        // The row now points at this device's copy (the same rows go to importTables).
        row.storageKey = stored.storageKey;
      } finally {
        platform.closeFile(opened);
      }
    } catch (err) {
      if (import.meta.env.DEV) console.error(err);
      filesFailed++;
    }
  }
  const summary = await importTables(repos.db, {
    tables: bundle.tables,
    unknownTables: bundle.unknownTables,
  });
  return { ...summary, filesFailed };
}

const NAMES: Partial<Record<BundleTable, [string, string]>> = {
  books: ['book', 'books'],
  equationNotes: ['note', 'notes'],
  pageInk: ['inked page', 'inked pages'],
  markers: ['marker', 'markers'],
  folders: ['folder', 'folders'],
  notebooks: ['notebook', 'notebooks'],
  notebookPages: ['notebook page', 'notebook pages'],
  storedFiles: ['image or file', 'images and files'],
};

/** "Imported 3 notes, 2 inked pages and 1 folder." */
export function importMessage(r: ImportResult): string {
  const parts: string[] = [];
  let other = 0;
  for (const [t, n] of Object.entries(r.written) as [BundleTable, number][]) {
    const name = NAMES[t];
    if (!name) other += n;
    else if (n > 0) parts.push(`${n} ${n === 1 ? name[0] : name[1]}`);
  }
  if (other > 0) parts.push(`${other} other ${other === 1 ? 'change' : 'changes'}`);
  const list =
    parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  const main = list ? `Imported ${list}.` : 'Nothing new: this device already had all of it.';
  return r.filesFailed > 0
    ? `${main} ${r.filesFailed} ${r.filesFailed === 1 ? 'image couldn’t' : 'images couldn’t'} be stored.`
    : main;
}
