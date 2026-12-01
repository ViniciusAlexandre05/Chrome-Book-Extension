import type { Folder, KeepMode, OpenedFile, Platform } from '@reader/core';
import type { Repositories } from '@reader/storage';
import { registerBook } from '../book/open-book';
import type { AddPdfsResult } from './add-pdfs-message';

/**
 * Adds picked PDFs to a folder (T2.4.3): each is kept where it is, copied into the app, or
 * moved (the host verifies the copy before deleting the original), then put in the library
 * and the folder. One after another, reporting progress; a failure doesn't stop the rest.
 */
export async function addPdfs(
  files: readonly OpenedFile[],
  mode: KeepMode,
  folder: Folder,
  deps: { platform: Platform; repos: Repositories },
  onProgress: (done: number, total: number) => void,
): Promise<AddPdfsResult> {
  const { platform, repos } = deps;
  const result: AddPdfsResult = { added: 0, failed: 0, keptBoth: 0 };
  for (const [i, picked] of files.entries()) {
    onProgress(i, files.length);
    try {
      let file = picked;
      let moved = false;
      if (mode !== 'place') {
        if (!platform.keepFile) throw new Error(`This device can't ${mode} files`);
        const kept = await platform.keepFile(picked, mode, folder.name);
        file = kept.file;
        moved = true;
        if (mode === 'move' && !kept.originalDeleted) result.keptBoth++;
        if (kept.location) result.location = kept.location;
      }
      const book = await registerBook(file, deps, { replaceHandle: moved });
      await repos.folderItems.add(folder.id, 'book', book.id);
      result.added++;
    } catch (err) {
      if (import.meta.env.DEV) console.error(err);
      result.failed++;
    }
  }
  onProgress(files.length, files.length);
  return result;
}
