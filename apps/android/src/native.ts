import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { OrientationLock } from '@reader/core';
import type { NativeBridge, NativeDoc } from './android-platform';

/** Mirrors `ReaderNativePlugin.java`. */
interface ReaderNativePlugin {
  pickPdf(): Promise<{ doc?: NativeDoc }>;
  pickDocs(options: { mimeTypes: string[] }): Promise<{ docs: NativeDoc[] }>;
  canMove(): Promise<{ ok: boolean }>;
  keep(options: {
    uri: string;
    mode: 'copy' | 'move';
    folder: string;
  }): Promise<{ doc: NativeDoc; originalDeleted: boolean; location?: string }>;
  stat(options: { uri: string }): Promise<{ doc?: NativeDoc }>;
  persist(options: { uri: string }): Promise<{ ok: boolean }>;
  release(options: { uri: string }): Promise<void>;
  setKeepAwake(options: { on: boolean }): Promise<void>;
  setOrientation(options: { lock: OrientationLock }): Promise<void>;
  addListener(event: 'incoming', listener: (doc: NativeDoc) => void): Promise<PluginListenerHandle>;
}

const ReaderNative = registerPlugin<ReaderNativePlugin>('ReaderNative');

/** Path served by `DocRangeHandler.java`: byte ranges of a document the app has access to. */
export const DOC_PATH = '/_reader_doc_';

export function nativeBridge(): NativeBridge {
  return {
    pickPdf: async () => (await ReaderNative.pickPdf()).doc ?? null,
    pickDocs: async (mimeTypes) =>
      (await ReaderNative.pickDocs({ mimeTypes: [...mimeTypes] })).docs,
    canMove: async () => (await ReaderNative.canMove()).ok,
    keep: (uri, mode, folder) => ReaderNative.keep({ uri, mode, folder }),
    stat: async (uri) => (await ReaderNative.stat({ uri })).doc ?? null,
    persist: async (uri) => (await ReaderNative.persist({ uri })).ok,
    release: (uri) => ReaderNative.release({ uri }),
    setKeepAwake: (on) => ReaderNative.setKeepAwake({ on }),
    setOrientation: (lock) => ReaderNative.setOrientation({ lock }),
    onIncoming(listener) {
      const handle = ReaderNative.addListener('incoming', listener);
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
