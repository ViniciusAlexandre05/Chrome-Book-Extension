import {
  checkRange,
  type AppUpdates,
  PlatformError,
  mimeFromName,
  type OpenedFile,
  type OrientationLock,
  type Platform,
  type RestoreResult,
  type WakeLockHandle,
} from '@reader/core';

/** A document Android gave the app access to: a `content://` URI plus what it reported. */
export interface NativeDoc {
  readonly uri: string;
  readonly name: string;
  readonly size: number;
  /** The provider's MIME type, when it reports one. */
  readonly mime?: string;
}

/** The native side (the `ReaderNative` plugin in `android/`), injected for tests. */
export interface NativeBridge {
  /** The system document picker (PDFs). Resolves `null` on cancel. */
  pickPdf(): Promise<NativeDoc | null>;
  /** The picker with several documents allowed, of these types (none given: any type). `[]` on cancel. */
  pickDocs(mimeTypes: readonly string[]): Promise<NativeDoc[]>;
  /** Moving into Documents is possible (Android 10+). */
  canMove(): Promise<boolean>;
  /** Copy into app storage or move into Documents/Reader/<folder> (verified before deleting). */
  keep(
    uri: string,
    mode: 'copy' | 'move',
    folder: string,
  ): Promise<{ doc: NativeDoc; originalDeleted: boolean; location?: string }>;
  /**
   * Copies a document into the app's own files/<sha256>/ (a folder's images and files, T2.4.3c);
   * the same bytes are kept once.
   */
  storeCopy(uri: string): Promise<{ doc: NativeDoc; hash: string }>;
  /** The system "Open with" chooser for a kept file. False when no app handles the type. */
  view(uri: string, mime: string): Promise<boolean>;
  /** Out of the app (T2.8.6): the share sheet, or the clipboard as a content URI. */
  send(name: string, mime: string, bytes: Uint8Array, mode: 'share' | 'copy'): Promise<void>;
  /** Current name and size, or `null` if the document is gone or access was lost. */
  stat(uri: string): Promise<NativeDoc | null>;
  /** Keeps read access across restarts. False when the sender didn't allow it. */
  persist(uri: string): Promise<boolean>;
  /** Gives up the kept access (the book was removed from the Library). */
  release(uri: string): Promise<void>;
  setKeepAwake(on: boolean): Promise<void>;
  /** Activity orientation: sensor-follows (auto) or locked to portrait / landscape. */
  setOrientation(lock: OrientationLock): Promise<void>;
  /**
   * Documents handed over by other apps ("Open with", share). The native side holds back the ones
   * that arrive before anyone listens (the launch intent). Returns an unsubscribe function.
   */
  onIncoming(listener: (doc: NativeDoc) => void): () => void;
  /** Files shared from another app ("Share → Add to folder…"), held back like `onIncoming`. */
  onShared(listener: (share: { docs: NativeDoc[]; failed: number }) => void): () => void;
}

export interface AndroidEnv {
  /** The standard web platform: URLs, drops, save/share work in the WebView as they are. */
  readonly web: Platform;
  readonly native: NativeBridge;
  /** Reads bytes `[start, end)` of a document (the app's range-serving request handler). */
  readonly readDoc: (uri: string, start: number, end: number) => Promise<Uint8Array>;
  readonly randomId: () => string;
  /** Where errors that have no UI to show them go (dev log). */
  readonly report: (error: unknown) => void;
  /** In-app updates from GitHub Releases (T2.7.1); absent in tests. */
  readonly updates?: AppUpdates;
}

/** Handle keys of documents the app keeps access to (other keys belong to the web platform). */
export const DOC_HANDLE_PREFIX = 'android-doc:';

/**
 * The Android `Platform` (v2 §2.1). Books are never copied: the app keeps read access to the
 * user's own file (Storage Access Framework) and reads it in ranges where it lives, so a 300 MB
 * book costs no extra storage. Plus "Open with" / share and a native keep-screen-on.
 */
export function createAndroidPlatform(env: AndroidEnv): Platform {
  const { web, native } = env;
  /** Open documents by OpenedFile id; other ids belong to the web platform. */
  const docs = new Map<string, NativeDoc>();
  /** Copies the app made (its storage, or its own Documents files): no grant to persist. */
  const owned = new Set<string>();
  let awake = 0;

  function register(doc: NativeDoc, as?: { name: string; mimeType: string }): OpenedFile {
    const id = env.randomId();
    docs.set(id, doc);
    return Object.freeze({
      id,
      name: as?.name ?? doc.name,
      size: doc.size,
      mimeType: as?.mimeType ?? mimeFromName(doc.name, doc.mime ?? ''),
      origin: { kind: 'local' } as const,
    });
  }

  return {
    ...web,
    kind: 'android',
    ...(env.updates ? { updates: env.updates } : {}),
    // A phone-sized or tablet WebView: always the touch UI.
    getDeviceClass: () => 'tablet',

    async openFile() {
      const doc = await native.pickPdf();
      return doc ? register(doc) : null;
    },

    async openFiles(options) {
      const types = options?.mimeTypes?.length ? options.mimeTypes : ['*/*'];
      return (await native.pickDocs(types)).map((d) => register(d));
    },

    async keepModes() {
      return (await native.canMove()) ? ['copy', 'move'] : ['copy'];
    },

    async keepFile(file, mode, folderName) {
      const doc = docs.get(file.id);
      if (!doc) throw new PlatformError('io', `"${file.name}" can't be copied from here`);
      let kept;
      try {
        kept = await native.keep(doc.uri, mode, folderName);
      } catch (cause) {
        throw new PlatformError('io', `Couldn't ${mode} "${file.name}"`, { cause });
      }
      docs.delete(file.id);
      owned.add(kept.doc.uri);
      return {
        file: register(kept.doc),
        originalDeleted: kept.originalDeleted,
        ...(kept.location ? { location: kept.location } : {}),
      };
    },

    async storeFile(file) {
      const doc = docs.get(file.id);
      if (!doc) {
        if (!web.storeFile) throw new PlatformError('unsupported', `"${file.name}" can't be kept`);
        return web.storeFile(file);
      }
      let kept;
      try {
        kept = await native.storeCopy(doc.uri);
      } catch (cause) {
        throw new PlatformError('io', `Couldn't copy "${file.name}"`, { cause });
      }
      owned.add(kept.doc.uri);
      return { storageKey: DOC_HANDLE_PREFIX + kept.doc.uri, hash: kept.hash };
    },

    async openStored(storageKey, info) {
      if (!storageKey.startsWith(DOC_HANDLE_PREFIX))
        return web.openStored?.(storageKey, info) ?? null;
      const doc = await native.stat(storageKey.slice(DOC_HANDLE_PREFIX.length));
      return doc ? register(doc, info) : null;
    },

    async viewExternally(storageKey, info) {
      if (!storageKey.startsWith(DOC_HANDLE_PREFIX)) return 'no-app';
      try {
        return (await native.view(storageKey.slice(DOC_HANDLE_PREFIX.length), info.mimeType))
          ? 'opened'
          : 'no-app';
      } catch (cause) {
        throw new PlatformError('io', `Couldn't open "${info.name}"`, { cause });
      }
    },

    async readRange(file, start, end) {
      const doc = docs.get(file.id);
      if (!doc) return web.readRange(file, start, end);
      checkRange(start, end, file.size);
      if (start === end) return new Uint8Array(0);
      try {
        return await env.readDoc(doc.uri, start, end);
      } catch (cause) {
        throw new PlatformError('io', `Couldn't read "${file.name}"`, { cause });
      }
    },

    closeFile(file) {
      if (!docs.delete(file.id)) web.closeFile(file);
    },

    async persistHandle(file) {
      const doc = docs.get(file.id);
      if (!doc) return web.persistHandle(file);
      if (owned.has(doc.uri)) return DOC_HANDLE_PREFIX + doc.uri;
      // Picked documents always allow it; "Open with" senders may not (then: choose again later).
      return (await native.persist(doc.uri)) ? DOC_HANDLE_PREFIX + doc.uri : null;
    },

    async restoreHandle(key, options): Promise<RestoreResult> {
      if (!key.startsWith(DOC_HANDLE_PREFIX)) return web.restoreHandle(key, options);
      const doc = await native.stat(key.slice(DOC_HANDLE_PREFIX.length));
      return doc ? { status: 'ok', file: register(doc) } : { status: 'missing' };
    },

    async forgetHandle(key) {
      if (key.startsWith(DOC_HANDLE_PREFIX))
        await native.release(key.slice(DOC_HANDLE_PREFIX.length));
      else await web.forgetHandle(key);
    },

    // FLAG_KEEP_SCREEN_ON: the WebView has no Wake Lock API, and the flag survives app switches.
    async keepAwake(): Promise<WakeLockHandle> {
      awake++;
      let released = false;
      let active = true;
      if (awake === 1) {
        await native.setKeepAwake(true).catch((e: unknown) => {
          active = false;
          env.report(e);
        });
      }
      return {
        get active() {
          return active && !released;
        },
        async release() {
          if (released) return;
          released = true;
          awake--;
          if (awake === 0) await native.setKeepAwake(false);
        },
      };
    },

    setOrientation: (lock) => native.setOrientation(lock),

    onIncomingFile(listener) {
      return native.onIncoming((doc) => listener(register(doc)));
    },

    // The WebView has no Web Share and won't put images on the clipboard: Android does both.
    async shareFile(req) {
      await native.send(req.suggestedName, req.mimeType, req.data, 'share');
      return 'shared';
    },

    copyImage: (png) => native.send('snip.png', 'image/png', png, 'copy'),

    onIncomingShare(listener) {
      return native.onShared(({ docs, failed }) =>
        listener({ files: docs.map((d) => register(d)), failed }),
      );
    },
  };
}
