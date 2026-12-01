import {
  folderFileKind,
  mimeFromName,
  type Folder,
  type OpenedFile,
  type Platform,
} from '@reader/core';
import type { Repositories } from '@reader/storage';

/**
 * Adds picked images and other files to a folder (§9.1, T2.4.3c): each is copied into the app's
 * own storage (the same content kept once, §9.2), recorded as a `StoredFile` and put in the
 * folder as an image or a file. One after another; a failure doesn't stop the rest. Every
 * picked file is closed afterwards.
 */
export async function addStoredFiles(
  files: readonly OpenedFile[],
  folder: Folder,
  deps: { platform: Platform; repos: Repositories },
  onProgress: (done: number, total: number) => void,
): Promise<{ added: number; failed: number }> {
  const { platform, repos } = deps;
  const result = { added: 0, failed: 0 };
  for (const [i, file] of files.entries()) {
    onProgress(i, files.length);
    try {
      if (!platform.storeFile) throw new Error("This device can't keep files");
      const { storageKey, hash } = await platform.storeFile(file);
      const stored = await repos.storedFiles.putByHash({
        hash,
        name: file.name,
        mime: mimeFromName(
          file.name,
          file.mimeType === 'application/octet-stream' ? '' : file.mimeType,
        ),
        size: file.size,
        storageKey,
      });
      const kind = folderFileKind(file.name, file.mimeType) === 'image' ? 'image' : 'file';
      await repos.folderItems.add(folder.id, kind, stored.id);
      result.added++;
    } catch (err) {
      if (import.meta.env.DEV) console.error(err);
      result.failed++;
    } finally {
      platform.closeFile(file);
    }
  }
  onProgress(files.length, files.length);
  return result;
}
