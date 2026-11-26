import type { FileLike } from '@reader/core';

/**
 * The app's private copies of opened books (v2 §2.1). Android hands the app a file only for the
 * moment it's picked, so a book must be copied to be reopenable from the Library.
 */
export interface BookStore {
  /** Copies `size` bytes, read in chunks through `read`, into a new entry. Returns its key. */
  put(
    name: string,
    size: number,
    read: (start: number, end: number) => Promise<Uint8Array>,
  ): Promise<string>;
  /** The stored file (with its original name), or null if it's gone. */
  get(key: string): Promise<FileLike | null>;
  remove(key: string): Promise<void>;
}

/** Chunk size for copies: big enough to be fast, small enough to keep memory flat. */
export const COPY_CHUNK = 4 * 1024 * 1024;

export interface OpfsWritable {
  write(data: Uint8Array<ArrayBuffer>): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}
export interface OpfsFileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<OpfsWritable>;
}
export interface OpfsDirectory {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirectory>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandle>;
  removeEntry(name: string): Promise<void>;
}

interface StoredMeta {
  name: string;
}

function parseMeta(text: string): StoredMeta | null {
  try {
    const v: unknown = JSON.parse(text);
    if (v && typeof v === 'object' && typeof (v as { name?: unknown }).name === 'string') {
      return { name: (v as { name: string }).name };
    }
    return null;
  } catch {
    return null;
  }
}

function isNotFound(e: unknown): boolean {
  return (e as { name?: unknown }).name === 'NotFoundError';
}

const KEY = /^[\w-]+$/;

/**
 * Books in the origin-private file system. The WebView keeps it in app storage, and reads from it
 * are plain `File.slice` calls, so pages load without the native bridge (protects open/scroll time).
 */
export function opfsBookStore(
  root: () => Promise<OpfsDirectory>,
  randomId: () => string,
): BookStore {
  const dir = async () => (await root()).getDirectoryHandle('books', { create: true });
  // Keys are only ever ids we made: never a path from elsewhere.
  const entry = (key: string, ext: 'pdf' | 'json') => {
    if (!KEY.test(key)) throw new Error(`Bad book key: ${key}`);
    return `${key}.${ext}`;
  };

  return {
    async put(name, size, read) {
      const key = randomId();
      const d = await dir();
      const out = await (
        await d.getFileHandle(entry(key, 'pdf'), { create: true })
      ).createWritable();
      try {
        for (let start = 0; start < size; start += COPY_CHUNK) {
          const chunk = await read(start, Math.min(size, start + COPY_CHUNK));
          await out.write(new Uint8Array(chunk));
        }
        await out.close();
        // The original name, so a reopened book looks like the file the user picked.
        const meta: StoredMeta = { name };
        const metaOut = await (
          await d.getFileHandle(entry(key, 'json'), { create: true })
        ).createWritable();
        await metaOut.write(new TextEncoder().encode(JSON.stringify(meta)));
        await metaOut.close();
      } catch (e) {
        await out.abort().catch(() => undefined);
        await d.removeEntry(entry(key, 'pdf')).catch(() => undefined);
        await d.removeEntry(entry(key, 'json')).catch(() => undefined);
        throw e;
      }
      return key;
    },

    async get(key) {
      if (!KEY.test(key)) return null;
      const d = await dir();
      let file: File;
      try {
        file = await (await d.getFileHandle(entry(key, 'pdf'))).getFile();
      } catch (e) {
        if (isNotFound(e)) return null;
        throw e;
      }
      let meta: StoredMeta | null = null;
      try {
        meta = parseMeta(
          await (await (await d.getFileHandle(entry(key, 'json'))).getFile()).text(),
        );
      } catch (e) {
        if (!isNotFound(e)) throw e;
      }
      return {
        name: meta?.name ?? file.name,
        size: file.size,
        type: 'application/pdf',
        lastModified: file.lastModified,
        slice: (start, end) => file.slice(start, end),
      };
    },

    async remove(key) {
      if (!KEY.test(key)) return;
      const d = await dir();
      for (const ext of ['pdf', 'json'] as const) {
        try {
          await d.removeEntry(entry(key, ext));
        } catch (e) {
          if (!isNotFound(e)) throw e;
        }
      }
    },
  };
}
