import { describe, expect, it, vi } from 'vitest';
import { PlatformError, type OpenedFile, type Platform } from '@reader/core';
import {
  createAndroidPlatform,
  DOC_HANDLE_PREFIX,
  type NativeBridge,
  type NativeDoc,
} from './android-platform';

function fakeWeb(): Platform {
  const notUsed = () => {
    throw new Error('not used in this test');
  };
  return {
    kind: 'web',
    getDeviceClass: () => 'desktop',
    openFile: notUsed,
    openUrl: notUsed,
    urlAccess: async () => 'unknown',
    requestUrlAccess: async () => false,
    openFileAccessSettings: async () => {},
    adoptFile: notUsed,
    readRange: vi.fn(async () => new Uint8Array([9])),
    closeFile: vi.fn(),
    persistHandle: vi.fn(async () => 'web-key'),
    restoreHandle: vi.fn(async () => ({ status: 'missing' as const })),
    forgetHandle: vi.fn(async () => {}),
    saveFile: notUsed,
    shareFile: notUsed,
    keepAwake: notUsed,
  };
}

const BOOK: NativeDoc = { uri: 'content://docs/book1', name: 'Craig.pdf', size: 300_000_000 };

function fakeNative() {
  const listeners = new Set<(d: NativeDoc) => void>();
  const shareListeners = new Set<(s: { docs: NativeDoc[]; failed: number }) => void>();
  const state = {
    picked: BOOK as NativeDoc | null,
    present: new Set([BOOK.uri]),
    persistable: new Set([BOOK.uri]),
    kept: new Set<string>(),
    awake: false,
    orientation: 'auto' as string,
    sent: [] as [string, string, number, string][],
    pending: null as NativeDoc | null,
    pickedMany: [] as NativeDoc[],
    canMove: true,
    keepFails: false,
    kept_: [] as [string, string, string][],
    pickedTypes: [] as readonly string[],
    viewed: [] as [string, string][],
    hasViewer: true,
  };
  const native: NativeBridge = {
    pickPdf: async () => state.picked,
    canMove: async () => state.canMove,
    async keep(uri, mode, folder) {
      state.kept_.push([uri, mode, folder]);
      if (state.keepFails) throw new Error('disk full');
      const where = mode === 'move' ? `content://media/${folder}/1` : 'file:///data/books/h/a.pdf';
      return {
        doc: { uri: where, name: 'Craig.pdf', size: BOOK.size },
        originalDeleted: mode === 'move',
        ...(mode === 'move' ? { location: `Documents/Reader/${folder}` } : {}),
      };
    },
    async storeCopy(uri) {
      const doc = { uri: 'file:///data/files/abc/board.jpg', name: 'board.jpg', size: 2048 };
      state.present.add(doc.uri);
      return { doc, hash: `abc-${uri.length}` };
    },
    async view(uri, mime) {
      state.viewed.push([uri, mime]);
      return state.hasViewer;
    },
    async send(name, mime, bytes, mode) {
      state.sent.push([name, mime, bytes.length, mode]);
    },
    pickDocs: async (mimeTypes) => {
      state.pickedTypes = mimeTypes;
      return state.pickedMany;
    },
    stat: async (uri) => (state.present.has(uri) ? { ...BOOK, uri } : null),
    async persist(uri) {
      if (!state.persistable.has(uri)) return false;
      state.kept.add(uri);
      return true;
    },
    async release(uri) {
      state.kept.delete(uri);
    },
    async setKeepAwake(on) {
      state.awake = on;
    },
    async setOrientation(lock) {
      state.orientation = lock;
    },
    onIncoming(l) {
      listeners.add(l);
      // Like the plugin's retained event: a document that came before the listener arrives now.
      const p = state.pending;
      state.pending = null;
      if (p) l(p);
      return () => listeners.delete(l);
    },
    onShared(l) {
      shareListeners.add(l);
      return () => shareListeners.delete(l);
    },
  };
  const share = (s: { docs: NativeDoc[]; failed: number }) => {
    for (const l of shareListeners) l(s);
  };
  const emit = (d: NativeDoc) => {
    for (const l of listeners) l(d);
  };
  return { native, state, emit, share };
}

function setup() {
  const web = fakeWeb();
  const { native, state, emit, share } = fakeNative();
  const reads: [string, number, number][] = [];
  const readDoc = vi.fn(async (uri: string, start: number, end: number) => {
    reads.push([uri, start, end]);
    return new Uint8Array(end - start);
  });
  const report = vi.fn();
  let n = 0;
  const platform = createAndroidPlatform({
    web,
    native,
    readDoc,
    randomId: () => `id${n++}`,
    report,
  });
  return { platform, web, state, emit, share, reads, readDoc, report };
}

describe('createAndroidPlatform', () => {
  it('copies or moves a picked book (T2.4.3b); the copy is read and remembered without a grant', async () => {
    const { platform, state, reads } = setup();
    expect(await platform.keepModes!()).toEqual(['copy', 'move']);
    state.canMove = false;
    expect(await platform.keepModes!()).toEqual(['copy']);

    const picked = (await platform.openFile()) as OpenedFile;
    const moved = await platform.keepFile!(picked, 'move', 'Robotics');
    expect(state.kept_).toEqual([[BOOK.uri, 'move', 'Robotics']]);
    expect(moved).toMatchObject({ originalDeleted: true, location: 'Documents/Reader/Robotics' });
    await platform.readRange(moved.file, 0, 8);
    expect(reads).toEqual([['content://media/Robotics/1', 0, 8]]);
    // An app-made copy needs no persistable grant: its key comes straight back.
    expect(await platform.persistHandle(moved.file)).toBe('android-doc:content://media/Robotics/1');
    expect(state.kept.size).toBe(0);

    state.keepFails = true;
    const again = (await platform.openFile()) as OpenedFile;
    await expect(platform.keepFile!(again, 'copy', 'Robotics')).rejects.toMatchObject({
      code: 'io',
    });
  });

  it('picks several documents at once, each read in place (T2.4.3)', async () => {
    const { platform, state, reads } = setup();
    const other = { uri: 'content://docs/b2', name: 'Spong.pdf', size: 1000 };
    state.pickedMany = [BOOK, other];
    const files = await platform.openFiles!({ mimeTypes: ['application/pdf'] });
    expect(state.pickedTypes).toEqual(['application/pdf']);
    expect(files.map((f) => f.name)).toEqual(['Craig.pdf', 'Spong.pdf']);
    await platform.readRange(files[1]!, 0, 10);
    expect(reads).toEqual([[other.uri, 0, 10]]);
    state.pickedMany = [];
    expect(await platform.openFiles!()).toEqual([]);
  });

  it('opens a picked book in place and reads it in ranges (no copy)', async () => {
    const { platform, reads } = setup();
    const file = await platform.openFile();
    expect(file).toMatchObject({ name: 'Craig.pdf', size: 300_000_000, origin: { kind: 'local' } });
    const bytes = await platform.readRange(file as OpenedFile, 1000, 66_536);
    expect(bytes.length).toBe(65_536);
    expect(reads).toEqual([[BOOK.uri, 1000, 66_536]]);
    expect(await platform.readRange(file as OpenedFile, 5, 5)).toHaveLength(0);
  });

  it('returns null when the picker is cancelled', async () => {
    const { platform, state } = setup();
    state.picked = null;
    expect(await platform.openFile()).toBeNull();
  });

  it('checks ranges and wraps read failures', async () => {
    const { platform, readDoc } = setup();
    const file = (await platform.openFile()) as OpenedFile;
    await expect(platform.readRange(file, 0, BOOK.size + 1)).rejects.toMatchObject({
      code: 'range',
    });
    readDoc.mockRejectedValueOnce(new Error('provider died'));
    const err = await platform.readRange(file, 0, 10).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PlatformError);
    expect((err as PlatformError).code).toBe('io');
  });

  it('keeps access to the file itself, so the Library reopens it after a restart', async () => {
    const { platform, state } = setup();
    const file = (await platform.openFile()) as OpenedFile;
    const key = await platform.persistHandle(file);
    expect(key).toBe(DOC_HANDLE_PREFIX + BOOK.uri);
    expect(state.kept.has(BOOK.uri)).toBe(true);
    const restored = await platform.restoreHandle(key ?? '', { requestPermission: false });
    expect(restored).toMatchObject({ status: 'ok', file: { name: 'Craig.pdf' } });
    state.present.delete(BOOK.uri); // moved or deleted
    expect(await platform.restoreHandle(key ?? '', { requestPermission: false })).toEqual({
      status: 'missing',
    });
    await platform.forgetHandle(key ?? '');
    expect(state.kept.size).toBe(0);
  });

  it('an "Open with" file whose sender allows no lasting access opens but isn’t kept', async () => {
    const { platform, state } = setup();
    state.pending = { uri: 'content://mail/attachment/7', name: 'paper.pdf', size: 10 };
    const got: OpenedFile[] = [];
    const stop = platform.onIncomingFile?.((f) => got.push(f));
    expect(got.map((f) => f.name)).toEqual(['paper.pdf']);
    expect(await platform.persistHandle(got[0] as OpenedFile)).toBeNull();
    stop?.();
  });

  it('delivers files handed over while running, until unsubscribed', () => {
    const { platform, emit } = setup();
    const got: string[] = [];
    const stop = platform.onIncomingFile?.((f) => got.push(f.name));
    emit({ uri: 'content://a', name: 'a.pdf', size: 1 });
    stop?.();
    emit({ uri: 'content://b', name: 'b.pdf', size: 1 });
    expect(got).toEqual(['a.pdf']);
  });

  it('shares and copies images through Android, not the WebView (T2.8.6)', async () => {
    const { platform, state } = setup();
    const data = new Uint8Array([1, 2, 3]);
    expect(
      await platform.shareFile({ suggestedName: 'p1 snip.png', mimeType: 'image/png', data }),
    ).toBe('shared');
    await platform.copyImage?.(data);
    expect(state.sent).toEqual([
      ['p1 snip.png', 'image/png', 3, 'share'],
      ['snip.png', 'image/png', 3, 'copy'],
    ]);
  });

  it('hands shared files over open, with the count that couldn’t be read (T2.4.4)', async () => {
    const { platform, share } = setup();
    const got: { names: string[]; types: string[]; failed: number }[] = [];
    const stop = platform.onIncomingShare?.(({ files, failed }) =>
      got.push({ names: files.map((f) => f.name), types: files.map((f) => f.mimeType), failed }),
    );
    share({
      docs: [
        { uri: 'content://g/1', name: 'board.jpg', size: 5, mime: 'image/jpeg' },
        { uri: 'content://g/2', name: 'lab.py', size: 3 },
      ],
      failed: 1,
    });
    stop?.();
    share({ docs: [{ uri: 'content://g/3', name: 'late.pdf', size: 1 }], failed: 0 });
    expect(got).toEqual([
      { names: ['board.jpg', 'lab.py'], types: ['image/jpeg', 'text/plain'], failed: 1 },
    ]);
  });

  it('leaves files and keys it doesn’t own to the web platform', async () => {
    const { platform, web } = setup();
    const url: OpenedFile = {
      id: 'web-1',
      name: 'a.pdf',
      size: 10,
      mimeType: 'application/pdf',
      origin: { kind: 'url', url: 'https://x/a.pdf' },
    };
    expect(await platform.readRange(url, 0, 1)).toEqual(new Uint8Array([9]));
    expect(await platform.persistHandle(url)).toBe('web-key');
    await platform.restoreHandle('web-key', { requestPermission: true });
    expect(web.restoreHandle).toHaveBeenCalled();
    await platform.forgetHandle('web-key');
    expect(web.forgetHandle).toHaveBeenCalledWith('web-key');
    platform.closeFile(url);
    expect(web.closeFile).toHaveBeenCalledWith(url);
  });

  it('a closed document is no longer read as ours', async () => {
    const { platform, web, readDoc } = setup();
    const file = (await platform.openFile()) as OpenedFile;
    platform.closeFile(file);
    await platform.readRange(file, 0, 1);
    expect(readDoc).not.toHaveBeenCalled();
    expect(web.readRange).toHaveBeenCalled();
  });

  it('is always the tablet UI on Android', () => {
    const { platform } = setup();
    expect(platform.getDeviceClass()).toBe('tablet');
    expect(platform.kind).toBe('android');
  });

  it('keeps the screen on while any lock is held', async () => {
    const { platform, state } = setup();
    const a = await platform.keepAwake();
    const b = await platform.keepAwake();
    expect(state.awake).toBe(true);
    await a.release();
    await a.release(); // twice is a no-op
    expect(state.awake).toBe(true);
    await b.release();
    expect(state.awake).toBe(false);
    expect(b.active).toBe(false);
  });

  it('keeps a picked image in app storage and reopens it by its key (T2.4.3c)', async () => {
    const { platform, state } = setup();
    state.pickedMany = [
      { uri: 'content://docs/img', name: 'board.jpg', size: 2048, mime: 'image/jpeg' },
    ];
    const [picked] = (await platform.openFiles?.({})) ?? [];
    expect(picked?.mimeType).toBe('image/jpeg');
    if (!picked) throw new Error('nothing picked');
    const stored = await platform.storeFile?.(picked);
    expect(stored).toEqual({
      storageKey: 'android-doc:file:///data/files/abc/board.jpg',
      hash: 'abc-18',
    });
    const reopened = await platform.openStored?.(stored?.storageKey ?? '', {
      name: 'Whiteboard.jpg',
      mimeType: 'image/jpeg',
    });
    expect(reopened).toMatchObject({ name: 'Whiteboard.jpg', mimeType: 'image/jpeg' });
    state.present.delete('file:///data/files/abc/board.jpg');
    expect(
      await platform.openStored?.(stored?.storageKey ?? '', { name: 'x', mimeType: 'image/jpeg' }),
    ).toBeNull();
  });

  it('hands a kept file to another app, or says none can open it', async () => {
    const { platform, state } = setup();
    const info = { name: 'k.py', mimeType: 'text/plain' };
    expect(await platform.viewExternally?.('android-doc:file:///data/files/h/k.py', info)).toBe(
      'opened',
    );
    expect(state.viewed).toEqual([['file:///data/files/h/k.py', 'text/plain']]);
    state.hasViewer = false;
    expect(await platform.viewExternally?.('android-doc:file:///data/files/h/k.py', info)).toBe(
      'no-app',
    );
  });

  it('locks the rotation natively', async () => {
    const { platform, state } = setup();
    await platform.setOrientation?.('landscape');
    expect(state.orientation).toBe('landscape');
    await platform.setOrientation?.('auto');
    expect(state.orientation).toBe('auto');
  });
});

describe('toBase64', () => {
  it('encodes in chunks, the same as one btoa', async () => {
    const { toBase64 } = await import('./native');
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 7) % 256);
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    expect(toBase64(new Uint8Array(0))).toBe('');
  });
});
