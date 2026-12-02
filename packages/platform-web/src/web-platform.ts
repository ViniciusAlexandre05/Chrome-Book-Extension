import {
  checkRange,
  classifyDevice,
  guessMimeType,
  PlatformError,
  type DeviceSignals,
  type DroppedFile,
  type FileLike,
  type FileOrigin,
  type OpenFileOptions,
  type OpenedFile,
  type Platform,
  type PlatformKind,
  type RestoreResult,
  type SaveFileRequest,
  type SaveResult,
  type ShareResult,
  type StoredBytes,
  type WakeLockHandle,
} from '@reader/core';
import {
  isAbortError,
  isFsFileHandle,
  isNotFoundError,
  type FsFileHandle,
  type FsPickerType,
  type ShowOpenFilePicker,
  type ShowSaveFilePicker,
} from './fs-access';
import type { HandleStorage } from './handle-store';

/** Everything the web platform touches, injected so it can be tested outside a browser. */
export interface WebPlatformEnv {
  readonly kind: PlatformKind;
  readonly fetch: typeof fetch;
  /** Persisted reopenable handles (IndexedDB in the browser). */
  readonly handles: HandleStorage;
  readonly randomId: () => string;
  readonly deviceSignals: () => DeviceSignals;
  /** Absent where the File System Access API isn't available. */
  readonly showOpenFilePicker?: ShowOpenFilePicker;
  readonly showSaveFilePicker?: ShowSaveFilePicker;
  /** `<input type=file>` fallback. Resolves `null` on cancel. */
  readonly pickFileFallback: (accept: string) => Promise<FileLike | null>;
  /** `<input type=file multiple>` fallback; absent hosts pick one file. */
  readonly pickFilesFallback?: (accept: string) => Promise<FileLike[]>;
  /** `<a download>` fallback for saving. */
  readonly downloadFile: (data: Uint8Array<ArrayBuffer>, name: string, mimeType: string) => void;
  readonly share?: {
    canShare(data: { files: File[] }): boolean;
    share(data: { files: File[]; title?: string }): Promise<void>;
  };
  readonly wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinel> };
  /** The async clipboard (T2.8.5–T2.8.6); `write` (images) is missing in some browsers. */
  readonly clipboard?: {
    writeText(text: string): Promise<void>;
    writeImage?(png: Uint8Array<ArrayBuffer>): Promise<void>;
  };
  readonly isVisible: () => boolean;
  /** Subscribe to visibility changes; returns an unsubscribe function. */
  readonly onVisibilityChange: (listener: () => void) => () => void;
  /**
   * The app's private file storage for folder images and files (T2.4.3c): the origin private
   * file system in browsers. Absent: `storeFile` isn't offered.
   */
  readonly fileStore?: BlobStore;
  /** SHA-256, hex. The browser's digest runs off the main thread. */
  readonly sha256?: (bytes: Uint8Array<ArrayBuffer>) => Promise<string>;
}

/** Named blobs in the app's own storage. */
export interface BlobStore {
  has(name: string): Promise<boolean>;
  put(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  /** The stored bytes, or `null` when there's no such blob. */
  get(name: string): Promise<FileLike | null>;
}

/** Storage keys of blobs in `fileStore`, named by content hash. */
const STORE_PREFIX = 'store:';

type Backing =
  | { readonly kind: 'blob'; readonly blob: FileLike; readonly handle?: FsFileHandle }
  | {
      readonly kind: 'url';
      readonly url: string;
      /** Set once we know the server ignores Range requests: the whole body, fetched once. */
      whole: Promise<Uint8Array> | null;
    };

const DEFAULT_PDF_NAME = 'document.pdf';

function nameFromUrl(url: string): string {
  try {
    const last = new URL(url).pathname.split('/').pop() ?? '';
    return decodeURIComponent(last) || DEFAULT_PDF_NAME;
  } catch {
    // Not a parseable URL: there's no path to take a name from.
    return DEFAULT_PDF_NAME;
  }
}

/** Parses the total size from `Content-Range: bytes 0-0/12345`. */
function totalFromContentRange(header: string | null): number | null {
  const m = header ? /\/(\d+)\s*$/.exec(header) : null;
  return m?.[1] ? Number(m[1]) : null;
}

function pickerTypes(options: OpenFileOptions): FsPickerType[] {
  const mimes = options.mimeTypes ?? [];
  const exts = [...(options.extensions ?? [])];
  if (mimes.length === 0) return [];
  return [
    {
      ...(options.description ? { description: options.description } : {}),
      accept: Object.fromEntries(mimes.map((m) => [m, exts])),
    },
  ];
}

/** Copy text and images, where the host has a clipboard (T2.8.5–T2.8.6). */
function clipboardMethods(clipboard: WebPlatformEnv['clipboard']): Partial<Platform> {
  if (!clipboard) return {};
  const { writeImage } = clipboard;
  return {
    copyText: (text) => clipboard.writeText(text),
    ...(writeImage ? { copyImage: (png: Uint8Array<ArrayBuffer>) => writeImage(png) } : {}),
  };
}

export function createWebPlatform(env: WebPlatformEnv): Platform {
  const openFiles = new Map<string, Backing>();
  const { handles } = env;

  function register(
    backing: Backing,
    meta: {
      name: string;
      size: number;
      mimeType: string;
      origin: FileOrigin;
      lastModified?: number;
    },
  ): OpenedFile {
    const id = env.randomId();
    openFiles.set(id, backing);
    return Object.freeze({ id, ...meta });
  }

  function backingOf(file: OpenedFile): Backing {
    const backing = openFiles.get(file.id);
    if (!backing) throw new PlatformError('closed', `"${file.name}" is not open`);
    return backing;
  }

  function registerBlob(blob: FileLike, handle?: FsFileHandle): OpenedFile {
    return register(handle ? { kind: 'blob', blob, handle } : { kind: 'blob', blob }, {
      name: blob.name,
      size: blob.size,
      mimeType: guessMimeType(blob.name, blob.type),
      origin: { kind: 'local' },
      ...(blob.lastModified === undefined ? {} : { lastModified: blob.lastModified }),
    });
  }

  async function fromHandle(handle: FsFileHandle): Promise<OpenedFile> {
    return registerBlob(await handle.getFile(), handle);
  }

  async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await env.fetch(url, init);
    } catch (cause) {
      throw new PlatformError('io', `Couldn't fetch ${url}`, { cause });
    }
    if (!res.ok) throw new PlatformError('io', `Fetching ${url} failed: HTTP ${res.status}`);
    return res;
  }

  async function wholeBody(res: Response): Promise<Uint8Array> {
    return new Uint8Array(await res.arrayBuffer());
  }

  async function openUrl(url: string): Promise<OpenedFile> {
    // A 1-byte range request tells us the size and whether the server supports ranges,
    // without downloading the book.
    const res = await fetchOk(url, { headers: { Range: 'bytes=0-0' } });
    const total =
      res.status === 206 ? totalFromContentRange(res.headers.get('Content-Range')) : null;
    const name = nameFromUrl(url);
    const reportedType = (res.headers.get('Content-Type') ?? '').split(';')[0]?.trim() ?? '';
    const meta = {
      name,
      mimeType: guessMimeType(name, reportedType),
      origin: { kind: 'url', url } as const,
    };
    if (total !== null) {
      await res.body?.cancel();
      return register({ kind: 'url', url, whole: null }, { ...meta, size: total });
    }
    // No range support (or no total): keep the full body we already received.
    const whole = await wholeBody(res);
    return register(
      { kind: 'url', url, whole: Promise.resolve(whole) },
      { ...meta, size: whole.length },
    );
  }

  async function saveFile(req: SaveFileRequest): Promise<SaveResult> {
    if (env.showSaveFilePicker) {
      try {
        // The picker requires an extension per MIME type; omit `types` if the name has none.
        const ext = /\.[^.]+$/.exec(req.suggestedName)?.[0];
        const handle = await env.showSaveFilePicker({
          suggestedName: req.suggestedName,
          types: ext ? [{ accept: { [req.mimeType]: [ext] } }] : [],
        });
        const writable = await handle.createWritable();
        await writable.write(req.data);
        await writable.close();
        return 'saved';
      } catch (e) {
        if (isAbortError(e)) return 'cancelled';
        throw new PlatformError('io', `Couldn't save "${req.suggestedName}"`, { cause: e });
      }
    }
    env.downloadFile(req.data, req.suggestedName, req.mimeType);
    return 'saved';
  }

  const platform: Platform = {
    kind: env.kind,

    getDeviceClass: () => classifyDevice(env.deviceSignals()),

    async openFile(options = {}) {
      if (env.showOpenFilePicker) {
        let picked: FsFileHandle[];
        try {
          picked = await env.showOpenFilePicker({ multiple: false, types: pickerTypes(options) });
        } catch (e) {
          if (isAbortError(e)) return null;
          throw new PlatformError('io', "Couldn't open the file picker", { cause: e });
        }
        const handle = picked[0];
        return handle ? fromHandle(handle) : null;
      }
      const accept = [...(options.mimeTypes ?? []), ...(options.extensions ?? [])].join(',');
      const file = await env.pickFileFallback(accept);
      return file ? registerBlob(file) : null;
    },

    async openFiles(options = {}) {
      if (env.showOpenFilePicker) {
        let picked: FsFileHandle[];
        try {
          picked = await env.showOpenFilePicker({ multiple: true, types: pickerTypes(options) });
        } catch (e) {
          if (isAbortError(e)) return [];
          throw new PlatformError('io', "Couldn't open the file picker", { cause: e });
        }
        return Promise.all(picked.map((h) => fromHandle(h)));
      }
      const accept = [...(options.mimeTypes ?? []), ...(options.extensions ?? [])].join(',');
      if (env.pickFilesFallback)
        return (await env.pickFilesFallback(accept)).map((f) => registerBlob(f));
      const one = await env.pickFileFallback(accept);
      return one ? [registerBlob(one)] : [];
    },

    ...(env.fileStore && env.sha256
      ? (() => {
          const store = env.fileStore;
          const sha256 = env.sha256;
          return {
            async storeFile(file: OpenedFile): Promise<StoredBytes> {
              const data = await platform.readRange(file, 0, file.size);
              const bytes = new Uint8Array(data.byteLength);
              bytes.set(data);
              const hash = await sha256(bytes);
              // The same content is kept once (§9.2).
              if (!(await store.has(hash))) await store.put(hash, bytes);
              return { storageKey: STORE_PREFIX + hash, hash };
            },
            async openStored(storageKey: string, info: { name: string; mimeType: string }) {
              if (!storageKey.startsWith(STORE_PREFIX)) return null;
              const blob = await store.get(storageKey.slice(STORE_PREFIX.length));
              if (!blob) return null;
              // The stored blob is named by hash: give it back its own name and type.
              return registerBlob({
                name: info.name,
                size: blob.size,
                type: info.mimeType,
                slice: (start, end) => blob.slice(start, end),
              });
            },
          };
        })()
      : {}),

    openUrl,

    // A plain web page can't grant itself cross-origin or file access.
    urlAccess: async () => 'unknown',
    requestUrlAccess: async () => false,
    openFileAccessSettings: async () => {},

    async adoptFile(dropped: DroppedFile) {
      return isFsFileHandle(dropped.handle)
        ? registerBlob(dropped.file, dropped.handle)
        : registerBlob(dropped.file);
    },

    async readRange(file, start, end) {
      checkRange(start, end, file.size);
      const backing = backingOf(file);
      if (start === end) return new Uint8Array(0);
      if (backing.kind === 'blob') {
        try {
          return new Uint8Array(await backing.blob.slice(start, end).arrayBuffer());
        } catch (cause) {
          // The file changed or vanished on disk after it was opened.
          throw new PlatformError('io', `Couldn't read "${file.name}"`, { cause });
        }
      }
      if (backing.whole) return (await backing.whole).slice(start, end);
      const res = await fetchOk(backing.url, { headers: { Range: `bytes=${start}-${end - 1}` } });
      if (res.status === 206) return wholeBody(res);
      // The server ignored the range: keep this full body so later reads don't refetch.
      backing.whole = wholeBody(res);
      return (await backing.whole).slice(start, end);
    },

    closeFile(file) {
      openFiles.delete(file.id);
    },

    async persistHandle(file) {
      const backing = backingOf(file);
      const key = env.randomId();
      if (backing.kind === 'url') {
        await handles.put(key, { kind: 'url', url: backing.url });
        return key;
      }
      if (!backing.handle) return null; // e.g. a file from <input type=file>
      await handles.put(key, { kind: 'fs', handle: backing.handle });
      return key;
    },

    async restoreHandle(key, { requestPermission }): Promise<RestoreResult> {
      const stored = await handles.get(key);
      if (!stored) return { status: 'missing' };
      if (stored.kind === 'url') return { status: 'ok', file: await openUrl(stored.url) };

      const { handle } = stored;
      let permission = await handle.queryPermission({ mode: 'read' });
      if (permission !== 'granted' && requestPermission) {
        try {
          permission = await handle.requestPermission({ mode: 'read' });
        } catch (e) {
          // Without a user gesture Chrome throws instead of prompting.
          if (!(isAbortError(e) || (e as { name?: unknown }).name === 'SecurityError')) throw e;
        }
      }
      if (permission !== 'granted') return { status: 'needs-permission' };
      try {
        return { status: 'ok', file: await fromHandle(handle) };
      } catch (e) {
        if (isNotFoundError(e)) return { status: 'missing' };
        throw new PlatformError('io', `Couldn't reopen "${handle.name}"`, { cause: e });
      }
    },

    forgetHandle: (key) => handles.delete(key),

    saveFile,

    ...clipboardMethods(env.clipboard),

    async shareFile(req): Promise<ShareResult> {
      const share = env.share;
      if (share) {
        const file = new File([req.data], req.suggestedName, { type: req.mimeType });
        if (share.canShare({ files: [file] })) {
          try {
            await share.share({ files: [file], title: req.suggestedName });
            return 'shared';
          } catch (e) {
            if (isAbortError(e)) return 'cancelled';
            throw new PlatformError('io', `Couldn't share "${req.suggestedName}"`, { cause: e });
          }
        }
      }
      return saveFile(req);
    },

    async keepAwake(): Promise<WakeLockHandle> {
      const wakeLock = env.wakeLock;
      if (!wakeLock) return { active: false, release: async () => {} };

      let sentinel: WakeLockSentinel | null = null;
      let released = false;
      const acquire = async () => {
        try {
          sentinel = await wakeLock.request('screen');
        } catch {
          // Expected when the page is hidden or the battery saver forbids it; `active`
          // reports false and we retry on the next visibility change.
          sentinel = null;
        }
      };

      await acquire();
      // Browsers drop the lock whenever the page is hidden; take it back when visible again.
      const unsubscribe = env.onVisibilityChange(() => {
        if (!released && env.isVisible() && (!sentinel || sentinel.released)) void acquire();
      });

      return {
        get active() {
          return !released && sentinel !== null && !sentinel.released;
        },
        async release() {
          released = true;
          unsubscribe();
          const s = sentinel;
          sentinel = null;
          await s?.release();
        },
      };
    },
  };
  return platform;
}
