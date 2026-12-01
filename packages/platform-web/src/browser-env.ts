import type { FileLike, PlatformKind } from '@reader/core';
import type { ShowOpenFilePicker, ShowSaveFilePicker } from './fs-access';
import type { WebPlatformEnv } from './web-platform';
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

/** The real browser environment. Only call this in a page (not a service worker). */
export function browserEnv(kind: PlatformKind): WebPlatformEnv {
  const w = window as WithPickers;
  const nav = navigator;
  return {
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
    isVisible: () => document.visibilityState === 'visible',
    onVisibilityChange: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
  };
}
