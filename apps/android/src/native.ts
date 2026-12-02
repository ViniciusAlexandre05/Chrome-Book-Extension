import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { parseChangelog, type AppUpdates, type OrientationLock } from '@reader/core';
// The update log ships inside the app (T2.7.2), so it opens offline.
import changelog from '../../../CHANGELOG.md?raw';
import type { NativeBridge, NativeDoc } from './android-platform';
import { parseUpdateState } from './update-state';

/** Mirrors `ReaderNativePlugin.java`. */
interface ReaderNativePlugin {
  pickPdf(): Promise<{ doc?: NativeDoc }>;
  pickDocs(options: { mimeTypes: string[] }): Promise<{ docs: NativeDoc[] }>;
  canMove(): Promise<{ ok: boolean }>;
  keep(options: {
    uri: string;
    mode: 'copy' | 'move';
    folder: string;
    into?: 'books' | 'files';
  }): Promise<{ doc: NativeDoc; originalDeleted: boolean; location?: string; hash?: string }>;
  view(options: { uri: string; mime: string }): Promise<{ opened: boolean }>;
  send(options: {
    name: string;
    mime: string;
    data: string;
    mode: 'share' | 'copy';
  }): Promise<void>;
  stat(options: { uri: string }): Promise<{ doc?: NativeDoc }>;
  persist(options: { uri: string }): Promise<{ ok: boolean }>;
  release(options: { uri: string }): Promise<void>;
  setKeepAwake(options: { on: boolean }): Promise<void>;
  setOrientation(options: { lock: OrientationLock }): Promise<void>;
  addListener(event: 'incoming', listener: (doc: NativeDoc) => void): Promise<PluginListenerHandle>;
  addListener(
    event: 'shared',
    listener: (share: { docs: NativeDoc[]; failed: number }) => void,
  ): Promise<PluginListenerHandle>;
}

const ReaderNative = registerPlugin<ReaderNativePlugin>('ReaderNative');

/** Bytes as base64 for the plugin bridge, in chunks (`String.fromCharCode` argument limits). */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Path served by `DocRangeHandler.java`: byte ranges of a document the app has access to. */
export const DOC_PATH = '/_reader_doc_';

export function nativeBridge(): NativeBridge {
  return {
    pickPdf: async () => (await ReaderNative.pickPdf()).doc ?? null,
    pickDocs: async (mimeTypes) =>
      (await ReaderNative.pickDocs({ mimeTypes: [...mimeTypes] })).docs,
    canMove: async () => (await ReaderNative.canMove()).ok,
    keep: (uri, mode, folder) => ReaderNative.keep({ uri, mode, folder }),
    async storeCopy(uri) {
      const kept = await ReaderNative.keep({ uri, mode: 'copy', folder: '', into: 'files' });
      if (!kept.hash) throw new Error('The copy has no hash');
      return { doc: kept.doc, hash: kept.hash };
    },
    view: async (uri, mime) => (await ReaderNative.view({ uri, mime })).opened,
    send: (name, mime, bytes, mode) =>
      ReaderNative.send({ name, mime, data: toBase64(bytes), mode }),
    stat: async (uri) => (await ReaderNative.stat({ uri })).doc ?? null,
    persist: async (uri) => (await ReaderNative.persist({ uri })).ok,
    release: (uri) => ReaderNative.release({ uri }),
    setKeepAwake: (on) => ReaderNative.setKeepAwake({ on }),
    setOrientation: (lock) => ReaderNative.setOrientation({ lock }),
    onIncoming(listener) {
      const handle = ReaderNative.addListener('incoming', listener);
      return () => void handle.then((h) => h.remove());
    },
    onShared(listener) {
      const handle = ReaderNative.addListener('shared', listener);
      return () => void handle.then((h) => h.remove());
    },
  };
}

/**
 * Reads `[start, end)` straight from the document: the WebView streams the bytes from the native
 * request handler, with no base64 trip over the plugin bridge (protects open and scroll time).
 */
export async function readDoc(uri: string, start: number, end: number): Promise<Uint8Array> {
  const res = await fetch(`${DOC_PATH}?uri=${encodeURIComponent(uri)}`, {
    headers: { Range: `bytes=${start}-${end - 1}` },
  });
  if (res.status !== 206) throw new Error(`Range read failed (${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length !== end - start) {
    throw new Error(`Range read returned ${bytes.length} bytes, expected ${end - start}`);
  }
  return bytes;
}

/** Mirrors `update/UpdaterPlugin.kt` (T2.7.1). */
interface ReaderUpdaterPlugin {
  state(): Promise<unknown>;
  check(options: { includeTest: boolean }): Promise<void>;
  loadVersions(options: { includeTest: boolean }): Promise<void>;
  clearResults(): Promise<void>;
  install(options: { tag: string }): Promise<void>;
  cancel(): Promise<void>;
  dismissUpdated(): Promise<void>;
  addListener(event: 'state', listener: (state: unknown) => void): Promise<PluginListenerHandle>;
}

const ReaderUpdater = registerPlugin<ReaderUpdaterPlugin>('ReaderUpdater');

export function nativeUpdates(): AppUpdates {
  return {
    state: async () => parseUpdateState(await ReaderUpdater.state()),
    subscribe(listener) {
      const handle = ReaderUpdater.addListener('state', (raw) => listener(parseUpdateState(raw)));
      return () => void handle.then((h) => h.remove());
    },
    check: (includeTest) => ReaderUpdater.check({ includeTest }),
    loadVersions: (includeTest) => ReaderUpdater.loadVersions({ includeTest }),
    clearResults: () => ReaderUpdater.clearResults(),
    install: (tag) => ReaderUpdater.install({ tag }),
    cancel: () => ReaderUpdater.cancel(),
    dismissUpdated: () => ReaderUpdater.dismissUpdated(),
    log: async () => parseChangelog(changelog),
  };
}
