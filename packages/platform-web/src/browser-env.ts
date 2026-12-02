import type { FileLike, PlatformKind } from '@reader/core';
import type { ShowOpenFilePicker, ShowSaveFilePicker } from './fs-access';
import type { BlobStore, WebPlatformEnv } from './web-platform';
import { HandleStore } from './handle-store';

type WithPickers = Window & {
  showOpenFilePicker?: ShowOpenFilePicker;
  showSaveFilePicker?: ShowSaveFilePicker;
};

function pickWithInput(accept: string): Promise<FileLike | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

function pickManyWithInput(accept: string): Promise<FileLike[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.addEventListener('change', () => resolve([...(input.files ?? [])]), { once: true });
    input.addEventListener('cancel', () => resolve([]), { once: true });
    input.click();
  });
}

function download(data: Uint8Array<ArrayBuffer>, name: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([data], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  // Revoke on the next task: the download has started by then.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Folder images and files (T2.4.3c) in the origin private file system, under `stored/`, named by
 * content hash. Per origin, like IndexedDB: the extension and the web harness each have theirs.
 */
function opfsStore(): BlobStore | undefined {
  const storage = navigator.storage as StorageManager | undefined;
  if (!storage?.getDirectory) return undefined;
  const dir = async () =>
    (await storage.getDirectory()).getDirectoryHandle('stored', { create: true });
  return {
    async has(name) {
      try {
        await (await dir()).getFileHandle(name);
        return true;
      } catch (e) {
        if ((e as { name?: unknown }).name === 'NotFoundError') return false;
        throw e;
      }
    },
    async put(name, bytes) {
      const handle = await (await dir()).getFileHandle(name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(bytes);
      await writable.close();
    },
    async get(name) {
      try {
        return await (await (await dir()).getFileHandle(name)).getFile();
      } catch (e) {
        if ((e as { name?: unknown }).name === 'NotFoundError') return null;
        throw e;
      }
    },
  };
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The real browser environment. Only call this in a page (not a service worker). */
export function browserEnv(kind: PlatformKind): WebPlatformEnv {
  const w = window as WithPickers;
  const nav = navigator;
  const fileStore = opfsStore();
  return {
    ...(fileStore ? { fileStore, sha256 } : {}),
    kind,
    fetch: (input, init) => fetch(input, init),
    handles: new HandleStore(indexedDB),
    randomId: () => crypto.randomUUID(),
    deviceSignals: () => ({
      primaryPointerCoarse: matchMedia('(pointer: coarse)').matches,
      maxTouchPoints: nav.maxTouchPoints,
      screenShortSideCssPx: Math.min(screen.width, screen.height),
    }),
    ...(w.showOpenFilePicker ? { showOpenFilePicker: w.showOpenFilePicker.bind(w) } : {}),
    ...(w.showSaveFilePicker ? { showSaveFilePicker: w.showSaveFilePicker.bind(w) } : {}),
    pickFileFallback: pickWithInput,
    pickFilesFallback: pickManyWithInput,
    downloadFile: download,
    ...('canShare' in nav && 'share' in nav
      ? {
          share: {
            canShare: (data: ShareData) => nav.canShare(data),
            share: (data: ShareData) => nav.share(data),
          },
        }
      : {}),
    ...('wakeLock' in nav ? { wakeLock: nav.wakeLock } : {}),
    ...(nav.clipboard
      ? {
          clipboard: {
            writeText: (text: string) => nav.clipboard.writeText(text),
            ...('ClipboardItem' in window && typeof nav.clipboard.write === 'function'
              ? {
                  writeImage: (png: Uint8Array<ArrayBuffer>) =>
                    nav.clipboard.write([
                      new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) }),
                    ]),
                }
              : {}),
          },
        }
      : {}),
    isVisible: () => document.visibilityState === 'visible',
    onVisibilityChange: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
  };
}
