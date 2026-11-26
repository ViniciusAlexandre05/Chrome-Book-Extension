import { describe, expect, it, vi } from 'vitest';
import type { FileLike, OpenedFile, Platform } from '@reader/core';
import {
  createAndroidPlatform,
  STORED_BOOK_PREFIX,
  type IncomingFile,
  type NativeBridge,
} from './android-platform';
import { COPY_CHUNK, opfsBookStore, type OpfsDirectory, type OpfsFileHandle } from './book-store';

/** In-memory stand-in for the origin-private file system. */
function fakeOpfs() {
  const files = new Map<string, Uint8Array>();
  const writes: number[] = [];
  const dir = (prefix: string): OpfsDirectory => ({
    async getDirectoryHandle(name) {
      return dir(`${prefix}${name}/`);
    },
    async getFileHandle(name, options) {
      const path = prefix + name;
      if (!files.has(path)) {
        if (!options?.create) throw Object.assign(new Error('nope'), { name: 'NotFoundError' });
        files.set(path, new Uint8Array(0));
      }
      const handle: OpfsFileHandle = {
        async getFile() {
          return new File([new Uint8Array(files.get(path) ?? [])], name);
        },
        async createWritable() {
          const parts: Uint8Array[] = [];
          return {
            async write(data) {
              writes.push(data.length);
              parts.push(data.slice());
            },
            async close() {
              const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
              let o = 0;
              for (const p of parts) {
                out.set(p, o);
                o += p.length;
              }
              files.set(path, out);
            },
            async abort() {},
          };
        },
      };
      return handle;
    },
    async removeEntry(name) {
      if (!files.delete(prefix + name)) {
        throw Object.assign(new Error('nope'), { name: 'NotFoundError' });
      }
    },
  });
  return { root: dir(''), files, writes };
}

function bytes(n: number): Uint8Array<ArrayBuffer> {
  return Uint8Array.from({ length: n }, (_, i) => i % 251);
}

async function readAll(f: FileLike): Promise<Uint8Array> {
  return new Uint8Array(await f.slice(0, f.size).arrayBuffer());
}

function fakeWeb(): Platform & { adopted: FileLike[] } {
  const adopted: FileLike[] = [];
  let n = 0;
  const notUsed = () => {
    throw new Error('not used in this test');
  };
  return {
    adopted,
    kind: 'web',
    getDeviceClass: () => 'desktop',
    openFile: notUsed,
    openUrl: notUsed,
    urlAccess: async () => 'unknown',
    requestUrlAccess: async () => false,
    openFileAccessSettings: async () => {},
    async adoptFile({ file }) {
      adopted.push(file);
      return {
        id: `f${n++}`,
        name: file.name,
        size: file.size,
        mimeType: file.type,
        origin: { kind: 'local' },
      };
    },
    async readRange(file, start, end) {
      const f = adopted.find((a) => a.name === file.name);
      if (!f) throw new Error('unknown file');
      return new Uint8Array(await f.slice(start, end).arrayBuffer());
    },
    closeFile: () => {},
    persistHandle: async () => 'web-key',
    restoreHandle: async () => ({ status: 'missing' }),
    forgetHandle: vi.fn(async () => {}),
    saveFile: notUsed,
    shareFile: notUsed,
    keepAwake: notUsed,
  };
}

function fakeNative(): NativeBridge & {
  awake: boolean;
  emit(f: IncomingFile): void;
  pending: IncomingFile | null;
  released: string[];
} {
  const listeners = new Set<(f: IncomingFile) => void>();
  const n = {
    awake: false,
    pending: null as IncomingFile | null,
    released: [] as string[],
    async setKeepAwake(on: boolean) {
      n.awake = on;
    },
    onIncoming(l: (f: IncomingFile) => void) {
      listeners.add(l);
      // Like the plugin's retained event: a file that came before the listener is delivered now.
      const p = n.pending;
      n.pending = null;
      if (p) l(p);
      return () => listeners.delete(l);
    },
    async readIncoming(f: IncomingFile) {
      return new File([bytes(10)], f.name, { type: f.mimeType });
    },
    async releaseIncoming(f: IncomingFile) {
      n.released.push(f.path);
    },
    emit(f: IncomingFile) {
      for (const l of listeners) l(f);
    },
  };
  return n;
}

function setup() {
  const opfs = fakeOpfs();
  let id = 0;
  const store = opfsBookStore(
    async () => opfs.root,
    () => `k${id++}`,
  );
  const web = fakeWeb();
  const native = fakeNative();
  const report = vi.fn();
  const platform = createAndroidPlatform({ web, store, native, report });
  return { opfs, store, web, native, report, platform };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('opfsBookStore', () => {
  it('copies in chunks and reads back with the original name', async () => {
    const { store, opfs } = setup();
    const data = bytes(COPY_CHUNK * 2 + 5);
    const key = await store.put('Craig.pdf', data.length, async (s, e) => data.slice(s, e));
    expect(opfs.writes.slice(0, 3)).toEqual([COPY_CHUNK, COPY_CHUNK, 5]);
    const back = await store.get(key);
    expect(back?.name).toBe('Craig.pdf');
    expect(back?.type).toBe('application/pdf');
    expect(await readAll(back as FileLike)).toEqual(data);
  });

  it('a failed copy leaves nothing behind', async () => {
    const { store, opfs } = setup();
    await expect(
      store.put('x.pdf', COPY_CHUNK * 2, async (s) => {
        if (s > 0) throw new Error('read failed');
        return bytes(COPY_CHUNK);
      }),
    ).rejects.toThrow('read failed');
    expect(opfs.files.size).toBe(0);
  });

  it('missing, removed and malformed keys', async () => {
    const { store } = setup();
    expect(await store.get('nope')).toBeNull();
    expect(await store.get('../etc')).toBeNull();
    const key = await store.put('a.pdf', 3, async () => bytes(3));
    await store.remove(key);
    await store.remove(key); // twice is fine
    expect(await store.get(key)).toBeNull();
  });
});

describe('createAndroidPlatform', () => {
  it('copies a local book on persist and reopens it from app storage', async () => {
    const { platform, web } = setup();
    const opened = await web.adoptFile({
      file: new File([bytes(100)], 'Book.pdf', { type: 'application/pdf' }),
    });
    const key = await platform.persistHandle(opened);
    expect(key?.startsWith(STORED_BOOK_PREFIX)).toBe(true);
    const restored = await platform.restoreHandle(key ?? '', { requestPermission: false });
    expect(restored.status).toBe('ok');
    const file = (restored as { file: OpenedFile }).file;
    expect(file.name).toBe('Book.pdf');
    expect(file.size).toBe(100);
    await platform.forgetHandle(key ?? '');
    expect(await platform.restoreHandle(key ?? '', { requestPermission: false })).toEqual({
      status: 'missing',
    });
  });

  it('leaves URL books and foreign keys to the web platform', async () => {
    const { platform, web } = setup();
    const url: OpenedFile = {
      id: 'u',
      name: 'a.pdf',
      size: 1,
      mimeType: 'application/pdf',
      origin: { kind: 'url', url: 'https://x/a.pdf' },
    };
    expect(await platform.persistHandle(url)).toBe('web-key');
    await platform.forgetHandle('web-key');
    expect(web.forgetHandle).toHaveBeenCalledWith('web-key');
  });

  it('is always the tablet UI on Android', () => {
    expect(setup().platform.getDeviceClass()).toBe('tablet');
    expect(setup().platform.kind).toBe('android');
  });

  it('keeps the screen on while any lock is held', async () => {
    const { platform, native } = setup();
    const a = await platform.keepAwake();
    const b = await platform.keepAwake();
    expect(native.awake).toBe(true);
    await a.release();
    await a.release(); // twice is a no-op
    expect(native.awake).toBe(true);
    await b.release();
    expect(native.awake).toBe(false);
    expect(b.active).toBe(false);
  });

  it('opens the launch file and files handed over later, then frees the native copy', async () => {
    const { platform, native } = setup();
    native.pending = {
      path: '/cache/incoming/1.pdf',
      name: 'Launch.pdf',
      mimeType: 'application/pdf',
    };
    const got: string[] = [];
    const stop = platform.onIncomingFile?.((f) => got.push(f.name));
    await flush();
    native.emit({ path: '/cache/incoming/2.pdf', name: 'Shared.pdf', mimeType: 'application/pdf' });
    await flush();
    expect(got).toEqual(['Launch.pdf', 'Shared.pdf']);
    expect(native.released).toEqual(['/cache/incoming/1.pdf', '/cache/incoming/2.pdf']);
    stop?.();
    native.emit({ path: '/cache/incoming/3.pdf', name: 'Late.pdf', mimeType: 'application/pdf' });
    await flush();
    expect(got).toHaveLength(2);
  });

  it('reports an incoming file that can’t be read instead of dropping it silently', async () => {
    const { platform, native, report } = setup();
    native.readIncoming = async () => {
      throw new Error('gone');
    };
    platform.onIncomingFile?.(() => {});
    native.emit({ path: '/x', name: 'x.pdf', mimeType: 'application/pdf' });
    await flush();
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: 'gone' }));
  });
});
