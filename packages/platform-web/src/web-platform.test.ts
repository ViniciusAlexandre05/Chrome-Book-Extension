import { describe, expect, it, vi } from 'vitest';
import { PlatformError, type FileLike, type OpenedFile } from '@reader/core';
import { createWebPlatform, type WebPlatformEnv } from './web-platform';
import type { FsFileHandle, FsPermissionState } from './fs-access';
import type { HandleStorage, StoredHandle } from './handle-store';

const BYTES = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);

function memoryHandles(): HandleStorage & { map: Map<string, StoredHandle> } {
  const map = new Map<string, StoredHandle>();
  return {
    map,
    put: async (k, v) => void map.set(k, v),
    get: async (k) => map.get(k),
    delete: async (k) => void map.delete(k),
  };
}

function fakeFile(name = 'book.pdf', bytes = BYTES, type = 'application/pdf'): File {
  return new File([bytes], name, { type, lastModified: 42 });
}

function fakeHandle(
  file: File,
  opts: {
    permission?: FsPermissionState;
    afterRequest?: FsPermissionState;
    missing?: boolean;
  } = {},
): FsFileHandle & { requests: number } {
  let permission = opts.permission ?? 'granted';
  const handle = {
    kind: 'file' as const,
    name: file.name,
    requests: 0,
    getFile: async () => {
      if (opts.missing) throw Object.assign(new Error('gone'), { name: 'NotFoundError' });
      return file;
    },
    queryPermission: async () => permission,
    requestPermission: async () => {
      handle.requests++;
      permission = opts.afterRequest ?? permission;
      return permission;
    },
  };
  return handle;
}

const abortError = () => Object.assign(new Error('cancelled'), { name: 'AbortError' });

function makeEnv(overrides: Partial<WebPlatformEnv> = {}) {
  let n = 0;
  const visibility = { visible: true, listeners: new Set<() => void>() };
  const env: WebPlatformEnv = {
    kind: 'web',
    fetch: vi.fn<typeof fetch>(),
    handles: memoryHandles(),
    randomId: () => `id-${++n}`,
    deviceSignals: () => ({
      primaryPointerCoarse: false,
      maxTouchPoints: 0,
      screenShortSideCssPx: 1080,
    }),
    pickFileFallback: vi.fn(async () => null),
    downloadFile: vi.fn(),
    isVisible: () => visibility.visible,
    onVisibilityChange: (l) => {
      visibility.listeners.add(l);
      return () => visibility.listeners.delete(l);
    },
    ...overrides,
  };
  const setVisible = (v: boolean) => {
    visibility.visible = v;
    visibility.listeners.forEach((l) => l());
  };
  return { env, platform: createWebPlatform(env), setVisible, visibility };
}

/** A server over BYTES that honours Range requests (or not). */
function rangeServer(supportsRanges: boolean) {
  return vi.fn<typeof fetch>(async (_url, init) => {
    const range = new Headers(init?.headers).get('Range');
    const m = range ? /bytes=(\d+)-(\d+)/.exec(range) : null;
    if (supportsRanges && m) {
      const start = Number(m[1]);
      const end = Number(m[2]) + 1;
      return new Response(BYTES.slice(start, end), {
        status: 206,
        headers: {
          'Content-Range': `bytes ${start}-${end - 1}/${BYTES.length}`,
          'Content-Type': 'application/pdf',
        },
      });
    }
    return new Response(BYTES, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
  });
}

describe('device class', () => {
  it('delegates to classifyDevice', () => {
    const { platform } = makeEnv({
      deviceSignals: () => ({
        primaryPointerCoarse: true,
        maxTouchPoints: 5,
        screenShortSideCssPx: 600,
      }),
    });
    expect(platform.getDeviceClass()).toBe('tablet');
  });
});

describe('openFiles (T2.4.3)', () => {
  it('asks the File System Access picker for several files', async () => {
    const a = fakeHandle(fakeFile('a.pdf'));
    const b = fakeHandle(fakeFile('b.pdf'));
    const showOpenFilePicker = vi.fn(async () => [a, b]);
    const { platform } = makeEnv({ showOpenFilePicker });
    const files = await platform.openFiles!({
      mimeTypes: ['application/pdf'],
      extensions: ['.pdf'],
    });
    expect(showOpenFilePicker).toHaveBeenCalledWith({
      multiple: true,
      types: [{ accept: { 'application/pdf': ['.pdf'] } }],
    });
    expect(files.map((f) => f.name)).toEqual(['a.pdf', 'b.pdf']);
    expect(await platform.readRange(files[1]!, 0, 4)).toEqual(BYTES.slice(0, 4));
  });

  it('cancel gives no files; without File System Access, <input multiple>', async () => {
    const { platform } = makeEnv({ showOpenFilePicker: async () => Promise.reject(abortError()) });
    expect(await platform.openFiles!()).toEqual([]);
    const pickFilesFallback = vi.fn(async () => [fakeFile('x.pdf'), fakeFile('y.pdf')]);
    const other = makeEnv({ pickFilesFallback }).platform;
    expect((await other.openFiles!({ extensions: ['.pdf'] })).map((f) => f.name)).toEqual([
      'x.pdf',
      'y.pdf',
    ]);
    expect(pickFilesFallback).toHaveBeenCalledWith('.pdf');
  });
});

describe('openFile', () => {
  it('uses the File System Access picker and reads ranges from the file', async () => {
    const handle = fakeHandle(fakeFile());
    const showOpenFilePicker = vi.fn(async () => [handle]);
    const { platform } = makeEnv({ showOpenFilePicker });

    const file = await platform.openFile({ mimeTypes: ['application/pdf'], extensions: ['.pdf'] });
    expect(showOpenFilePicker).toHaveBeenCalledWith({
      multiple: false,
      types: [{ accept: { 'application/pdf': ['.pdf'] } }],
    });
    expect(file).toMatchObject({
      name: 'book.pdf',
      size: 1000,
      mimeType: 'application/pdf',
      origin: { kind: 'local' },
      lastModified: 42,
    });
    expect(Object.isFrozen(file)).toBe(true);
    expect(await platform.readRange(file!, 10, 20)).toEqual(BYTES.slice(10, 20));
  });

  it('returns null when the user cancels the picker', async () => {
    const { platform } = makeEnv({ showOpenFilePicker: async () => Promise.reject(abortError()) });
    expect(await platform.openFile()).toBeNull();
  });

  it('wraps other picker failures in a PlatformError', async () => {
    const { platform } = makeEnv({
      showOpenFilePicker: async () => Promise.reject(new Error('boom')),
    });
    await expect(platform.openFile()).rejects.toMatchObject({ code: 'io' });
  });

  it('falls back to <input type=file> without File System Access', async () => {
    const pickFileFallback = vi.fn(async (_accept: string): Promise<FileLike | null> =>
      fakeFile('x.PDF', BYTES, ''),
    );
    const { platform } = makeEnv({ pickFileFallback });
    const file = await platform.openFile({ mimeTypes: ['application/pdf'], extensions: ['.pdf'] });
    expect(pickFileFallback).toHaveBeenCalledWith('application/pdf,.pdf');
    expect(file?.mimeType).toBe('application/pdf'); // guessed from the extension
    expect(await platform.persistHandle(file!)).toBeNull(); // nothing to reopen later
  });
});

describe('readRange', () => {
  it('validates ranges and allows empty reads', async () => {
    const { platform } = makeEnv();
    const file = await platform.adoptFile({ file: fakeFile() });
    expect(await platform.readRange(file, 1000, 1000)).toEqual(new Uint8Array(0));
    await expect(platform.readRange(file, 0, 1001)).rejects.toMatchObject({ code: 'range' });
    await expect(platform.readRange(file, 5, 4)).rejects.toBeInstanceOf(PlatformError);
  });

  it('only reads the requested slice of a local file', async () => {
    const { platform } = makeEnv();
    const blob = fakeFile();
    const slice = vi.spyOn(blob, 'slice');
    const file = await platform.adoptFile({ file: blob });
    await platform.readRange(file, 100, 300);
    expect(slice).toHaveBeenCalledWith(100, 300);
  });

  it('fails with "closed" after closeFile', async () => {
    const { platform } = makeEnv();
    const file = await platform.adoptFile({ file: fakeFile() });
    platform.closeFile(file);
    await expect(platform.readRange(file, 0, 1)).rejects.toMatchObject({ code: 'closed' });
  });

  it('rejects files from another platform instance', async () => {
    const { platform } = makeEnv();
    const foreign: OpenedFile = {
      id: 'nope',
      name: 'x',
      size: 10,
      mimeType: 'application/pdf',
      origin: { kind: 'local' },
    };
    await expect(platform.readRange(foreign, 0, 1)).rejects.toMatchObject({ code: 'closed' });
  });

  it('wraps a read failure (file changed on disk) in an io PlatformError', async () => {
    const { platform } = makeEnv();
    const broken: FileLike = {
      name: 'b.pdf',
      size: 10,
      type: 'application/pdf',
      slice: () => ({ arrayBuffer: () => Promise.reject(new Error('NotReadableError')) }),
    };
    const file = await platform.adoptFile({ file: broken });
    await expect(platform.readRange(file, 0, 5)).rejects.toMatchObject({ code: 'io' });
  });
});

describe('openUrl', () => {
  it('learns the size from a 1-byte range request and fetches ranges lazily', async () => {
    const fetch = rangeServer(true);
    const { platform } = makeEnv({ fetch });
    const file = await platform.openUrl('https://example.org/books/My%20Book.pdf?x=1');
    expect(file).toMatchObject({
      name: 'My Book.pdf',
      size: 1000,
      mimeType: 'application/pdf',
      origin: { kind: 'url', url: 'https://example.org/books/My%20Book.pdf?x=1' },
    });
    expect(await platform.readRange(file, 500, 600)).toEqual(BYTES.slice(500, 600));
    const lastInit = fetch.mock.calls.at(-1)?.[1];
    expect(new Headers(lastInit?.headers).get('Range')).toBe('bytes=500-599');
  });

  it('buffers the whole body once when the server ignores ranges', async () => {
    const fetch = rangeServer(false);
    const { platform } = makeEnv({ fetch });
    const file = await platform.openUrl('https://example.org/');
    expect(file.name).toBe('document.pdf');
    expect(file.size).toBe(1000);
    expect(await platform.readRange(file, 0, 3)).toEqual(BYTES.slice(0, 3));
    expect(await platform.readRange(file, 997, 1000)).toEqual(BYTES.slice(997, 1000));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reports HTTP errors and network failures as io errors', async () => {
    const http = makeEnv({ fetch: async () => new Response('', { status: 404 }) });
    await expect(http.platform.openUrl('https://x/a.pdf')).rejects.toMatchObject({ code: 'io' });
    const net = makeEnv({ fetch: async () => Promise.reject(new TypeError('offline')) });
    await expect(net.platform.openUrl('https://x/a.pdf')).rejects.toMatchObject({ code: 'io' });
  });
});

describe('persist / restore handles', () => {
  it('round-trips a File System Access handle', async () => {
    const handle = fakeHandle(fakeFile());
    const { platform } = makeEnv({ showOpenFilePicker: async () => [handle] });
    const file = await platform.openFile();
    const key = await platform.persistHandle(file!);
    expect(key).toBeTypeOf('string');

    const restored = await platform.restoreHandle(key!, { requestPermission: false });
    expect(restored.status).toBe('ok');
    if (restored.status === 'ok') {
      expect(await platform.readRange(restored.file, 0, 4)).toEqual(BYTES.slice(0, 4));
    }
  });

  it('round-trips a dropped file that came with a handle', async () => {
    const file = fakeFile();
    const { platform } = makeEnv();
    const opened = await platform.adoptFile({ file, handle: fakeHandle(file) });
    const key = await platform.persistHandle(opened);
    expect((await platform.restoreHandle(key!, { requestPermission: false })).status).toBe('ok');
  });

  it('asks for permission only when allowed to', async () => {
    const handle = fakeHandle(fakeFile(), { permission: 'prompt', afterRequest: 'granted' });
    const { env, platform } = makeEnv();
    await env.handles.put('k', { kind: 'fs', handle });

    expect(await platform.restoreHandle('k', { requestPermission: false })).toEqual({
      status: 'needs-permission',
    });
    expect(handle.requests).toBe(0);
    expect((await platform.restoreHandle('k', { requestPermission: true })).status).toBe('ok');
    expect(handle.requests).toBe(1);
  });

  it('stays needs-permission when the user denies it', async () => {
    const handle = fakeHandle(fakeFile(), { permission: 'prompt', afterRequest: 'denied' });
    const { env, platform } = makeEnv();
    await env.handles.put('k', { kind: 'fs', handle });
    expect((await platform.restoreHandle('k', { requestPermission: true })).status).toBe(
      'needs-permission',
    );
  });

  it('treats a request without a user gesture as needs-permission', async () => {
    const handle = fakeHandle(fakeFile(), { permission: 'prompt' });
    handle.requestPermission = async () =>
      Promise.reject(Object.assign(new Error('no gesture'), { name: 'SecurityError' }));
    const { env, platform } = makeEnv();
    await env.handles.put('k', { kind: 'fs', handle });
    expect((await platform.restoreHandle('k', { requestPermission: true })).status).toBe(
      'needs-permission',
    );
  });

  it('reports missing keys and moved/deleted files as missing', async () => {
    const { env, platform } = makeEnv();
    expect(await platform.restoreHandle('nope', { requestPermission: false })).toEqual({
      status: 'missing',
    });
    await env.handles.put('gone', {
      kind: 'fs',
      handle: fakeHandle(fakeFile(), { missing: true }),
    });
    expect((await platform.restoreHandle('gone', { requestPermission: false })).status).toBe(
      'missing',
    );
  });

  it('round-trips URL books and forgets handles', async () => {
    const { platform } = makeEnv({ fetch: rangeServer(true) });
    const file = await platform.openUrl('https://example.org/a.pdf');
    const key = (await platform.persistHandle(file))!;
    const restored = await platform.restoreHandle(key, { requestPermission: false });
    expect(restored).toMatchObject({ status: 'ok', file: { origin: { kind: 'url' } } });

    await platform.forgetHandle(key);
    expect((await platform.restoreHandle(key, { requestPermission: false })).status).toBe(
      'missing',
    );
  });
});

describe('saveFile / shareFile', () => {
  const req = {
    suggestedName: 'notes.bookdata',
    mimeType: 'application/gzip',
    data: new Uint8Array([1, 2, 3]),
  };

  it('writes through the save picker', async () => {
    const written: unknown[] = [];
    const close = vi.fn(async () => {});
    const showSaveFilePicker = vi.fn(async () => ({
      createWritable: async () => ({ write: async (d: unknown) => void written.push(d), close }),
    }));
    const { platform } = makeEnv({ showSaveFilePicker });
    expect(await platform.saveFile(req)).toBe('saved');
    expect(showSaveFilePicker).toHaveBeenCalledWith({
      suggestedName: 'notes.bookdata',
      types: [{ accept: { 'application/gzip': ['.bookdata'] } }],
    });
    expect(written).toEqual([req.data]);
    expect(close).toHaveBeenCalled();
  });

  it('returns cancelled when the save picker is dismissed', async () => {
    const { platform } = makeEnv({ showSaveFilePicker: async () => Promise.reject(abortError()) });
    expect(await platform.saveFile(req)).toBe('cancelled');
  });

  it('downloads when there is no save picker', async () => {
    const { env, platform } = makeEnv();
    expect(await platform.saveFile(req)).toBe('saved');
    expect(env.downloadFile).toHaveBeenCalledWith(req.data, 'notes.bookdata', 'application/gzip');
  });

  it('shares when files can be shared, and falls back to saving otherwise', async () => {
    const share = vi.fn(async () => {});
    const sharing = makeEnv({ share: { canShare: () => true, share } });
    expect(await sharing.platform.shareFile(req)).toBe('shared');
    expect(share).toHaveBeenCalledOnce();

    const noFiles = makeEnv({ share: { canShare: () => false, share } });
    expect(await noFiles.platform.shareFile(req)).toBe('saved');
    expect(noFiles.env.downloadFile).toHaveBeenCalled();
  });

  it('returns cancelled when the share sheet is dismissed', async () => {
    const { platform } = makeEnv({
      share: { canShare: () => true, share: async () => Promise.reject(abortError()) },
    });
    expect(await platform.shareFile(req)).toBe('cancelled');
  });
});

describe('keepAwake', () => {
  function fakeWakeLock() {
    const sentinels: { released: boolean; release: () => Promise<void> }[] = [];
    let fail = false;
    return {
      sentinels,
      setFail: (f: boolean) => void (fail = f),
      wakeLock: {
        request: vi.fn(async () => {
          if (fail) throw new Error('NotAllowedError');
          const s = {
            released: false,
            release: async () => void (s.released = true),
          };
          sentinels.push(s);
          return s as unknown as WakeLockSentinel;
        }),
      },
    };
  }

  it('is a no-op where unsupported', async () => {
    const { platform } = makeEnv();
    const lock = await platform.keepAwake();
    expect(lock.active).toBe(false);
    await expect(lock.release()).resolves.toBeUndefined();
  });

  it('re-acquires the lock when the page becomes visible again', async () => {
    const wl = fakeWakeLock();
    const { platform, setVisible } = makeEnv({ wakeLock: wl.wakeLock });
    const lock = await platform.keepAwake();
    expect(lock.active).toBe(true);

    wl.sentinels[0]!.released = true; // the browser drops it when hidden
    setVisible(false);
    expect(lock.active).toBe(false);
    setVisible(true);
    await vi.waitFor(() => expect(lock.active).toBe(true));
    expect(wl.wakeLock.request).toHaveBeenCalledTimes(2);

    await lock.release();
    expect(lock.active).toBe(false);
    setVisible(true);
    expect(wl.wakeLock.request).toHaveBeenCalledTimes(2); // no re-acquire after release
  });

  it('reports inactive when the request is refused', async () => {
    const wl = fakeWakeLock();
    wl.setFail(true);
    const { platform } = makeEnv({ wakeLock: wl.wakeLock });
    expect((await platform.keepAwake()).active).toBe(false);
  });
});

describe('stored files (T2.4.3c)', () => {
  function memoryStore() {
    const blobs = new Map<string, Uint8Array>();
    const puts = vi.fn();
    return {
      blobs,
      puts,
      store: {
        has: async (name: string) => blobs.has(name),
        put: async (name: string, bytes: Uint8Array) => {
          puts(name);
          blobs.set(name, bytes.slice());
        },
        get: async (name: string) => {
          const b = blobs.get(name);
          return b ? new File([b.slice()], name) : null;
        },
      },
    };
  }
  // A stand-in digest: deterministic per content, enough to test dedup.
  const sha256 = async (bytes: Uint8Array) => `h${bytes.length}-${bytes[0]}-${bytes.at(-1)}`;

  it('is offered only with a file store', () => {
    expect(makeEnv().platform.storeFile).toBeUndefined();
    const { store } = memoryStore();
    expect(makeEnv({ fileStore: store, sha256 }).platform.storeFile).toBeTypeOf('function');
  });

  it('stores the bytes once per content and reopens them under their own name and type', async () => {
    const { store, puts } = memoryStore();
    const { platform } = makeEnv({ fileStore: store, sha256 });
    const a = await platform.adoptFile({ file: fakeFile('a.png', BYTES, 'image/png') });
    const b = await platform.adoptFile({ file: fakeFile('copy.png', BYTES, 'image/png') });
    const first = await platform.storeFile?.(a);
    const second = await platform.storeFile?.(b);
    expect(first).toEqual(second);
    expect(puts).toHaveBeenCalledTimes(1);

    const opened = await platform.openStored?.(first?.storageKey ?? '', {
      name: 'whiteboard.png',
      mimeType: 'image/png',
    });
    expect(opened).toMatchObject({ name: 'whiteboard.png', mimeType: 'image/png', size: 1000 });
    if (!opened) throw new Error('not reopened');
    expect(await platform.readRange(opened, 0, 1000)).toEqual(BYTES);
  });

  it('a missing or foreign key reopens nothing', async () => {
    const { store } = memoryStore();
    const { platform } = makeEnv({ fileStore: store, sha256 });
    const info = { name: 'x', mimeType: 'text/plain' };
    expect(await platform.openStored?.('store:nothing', info)).toBeNull();
    expect(await platform.openStored?.('android-doc:file:///x', info)).toBeNull();
  });
});
