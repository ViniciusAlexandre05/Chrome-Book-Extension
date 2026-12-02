import { folderFileKind, type Folder, type OpenedFile, type Platform } from '@reader/core';
import type { Repositories } from '@reader/storage';
import { addPdfs } from './add-pdfs';
import { addStoredFiles } from './add-files';

/**
 * Adds files shared from another app to a folder (T2.4.4). Images and other files are stored
 * like picked ones. PDFs are copied into the app where the host can: a share's access lasts
 * only while the app runs, so a book kept in place couldn't be reopened later (on the web
 * there's no copy, and a dropped-in book is read in place as before).
 */
export async function addShared(
  files: readonly OpenedFile[],
  folder: Folder,
  deps: { platform: Platform; repos: Repositories },
  onProgress: (done: number, total: number) => void,
): Promise<{ added: number; failed: number }> {
  const pdfs = files.filter((f) => folderFileKind(f.name, f.mimeType) === 'book');
  const others = files.filter((f) => folderFileKind(f.name, f.mimeType) !== 'book');
  const total = files.length;
  const stored = await addStoredFiles(others, folder, deps, (done) => onProgress(done, total));
  const modes = (await deps.platform.keepModes?.()) ?? [];
  const books = await addPdfs(
    pdfs,
    modes.includes('copy') ? 'copy' : 'place',
    folder,
    deps,
    (done) => onProgress(others.length + done, total),
  );
  return { added: stored.added + books.added, failed: stored.failed + books.failed };
}
