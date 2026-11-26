import type { FileLike, OpenedFile, Platform, RestoreResult, WakeLockHandle } from '@reader/core';
import type { BookStore } from './book-store';

/** A file another app handed over ("Open with", share), copied by the native side into cache. */
export interface IncomingFile {
  readonly path: string;
  readonly name: string;
  readonly mimeType: string;
}

/** The native side (the `ReaderNative` plugin in `android/`), injected for tests. */
export interface NativeBridge {
  setKeepAwake(on: boolean): Promise<void>;
  /**
   * Files handed over by other apps. The native side holds back files that arrive before anyone
   * listens (the launch intent), and delivers them on subscribe. Returns an unsubscribe function.
   */
  onIncoming(listener: (file: IncomingFile) => void): () => void;
  /** The incoming file, readable in ranges, named as the sending app named it. */
  readIncoming(file: IncomingFile): Promise<FileLike>;
  /** Deletes the native cache copy (its bytes are already read). */
  releaseIncoming(file: IncomingFile): Promise<void>;
}

export interface AndroidEnv {
  /** The standard web platform: picker, ranges, URLs, save/share all work in the WebView. */
  readonly web: Platform;
  readonly store: BookStore;
  readonly native: NativeBridge;
  /** Where errors that have no UI to show them go (dev log). */
  readonly report: (error: unknown) => void;
}

/** Handle keys of books copied into app storage (other keys belong to the web platform). */
export const STORED_BOOK_PREFIX = 'app-book:';

/**
 * The Android `Platform` (v2 §2.1): the web platform plus app-storage copies of books (so the
 * Library reopens them), "Open with" / share intents, and a native keep-screen-on.
 */
export function createAndroidPlatform(env: AndroidEnv): Platform {
  const { web, store, native } = env;
  let awake = 0;

  async function adopt(file: FileLike): Promise<OpenedFile> {
    return web.adoptFile({ file });
  }

  return {
    ...web,
    kind: 'android',
    // A phone-sized or tablet WebView: always the touch UI.
    getDeviceClass: () => 'tablet',

    async persistHandle(file) {
      if (file.origin.kind === 'url') return web.persistHandle(file);
      // Runs in the background after the book opened (open-book `remember`): copy in chunks.
      const key = await store.put(file.name, file.size, (start, end) =>
        web.readRange(file, start, end),
      );
      return STORED_BOOK_PREFIX + key;
    },

    async restoreHandle(key, options): Promise<RestoreResult> {
      if (!key.startsWith(STORED_BOOK_PREFIX)) return web.restoreHandle(key, options);
      const file = await store.get(key.slice(STORED_BOOK_PREFIX.length));
      return file ? { status: 'ok', file: await adopt(file) } : { status: 'missing' };
    },

    async forgetHandle(key) {
      if (key.startsWith(STORED_BOOK_PREFIX)) {
        await store.remove(key.slice(STORED_BOOK_PREFIX.length));
      } else {
        await web.forgetHandle(key);
      }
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

    onIncomingFile(listener) {
      let live = true;
      const receive = (incoming: IncomingFile) => {
        void native
          .readIncoming(incoming)
          .then(async (bytes) => {
            const file = await adopt(bytes);
            await native.releaseIncoming(incoming).catch(env.report);
            if (live) listener(file);
          })
          .catch(env.report);
      };
      const unsubscribe = native.onIncoming(receive);
      return () => {
        live = false;
        unsubscribe();
      };
    },
  };
}
