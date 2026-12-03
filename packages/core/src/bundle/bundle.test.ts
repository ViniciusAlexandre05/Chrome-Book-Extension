import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  BUNDLE_FORMAT_VERSION,
  BundleError,
  decodeBundle,
  encodeBundle,
  fromBase64,
  toBase64,
  type Bundle,
} from './format.ts';
import { mergeBundle } from './merge.ts';

const base = (id: string, updatedAt: number, extra: Record<string, unknown> = {}) => ({
  id,
  createdAt: 1,
  updatedAt,
  deleted: false,
  ...extra,
});

const book = (id: string, updatedAt: number, extra: Record<string, unknown> = {}) =>
  base(id, updatedAt, {
    title: 'Robotics',
    fileName: 'robotics.pdf',
    fileSize: 10,
    fingerprint: 'fp',
    sha256: 'sha',
    pageCount: 3,
    pageSizes: [],
    lastOpenedAt: 5,
    indexVersion: 0,
    folderIds: [],
    handleKey: null,
    lastPosition: null,
    ...extra,
  });

describe('base64', () => {
  it('round-trips any bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 300 }), (bytes) => {
        expect([...fromBase64(toBase64(bytes))]).toEqual([...bytes]);
      }),
    );
  });
  it('matches the standard alphabet', () => {
    expect(toBase64(new Uint8Array([104, 105]))).toBe('aGk=');
    expect(toBase64(new Uint8Array([1, 2, 3]))).toBe('AQID');
  });
  it('rejects junk', () => {
    expect(() => fromBase64('a$bc')).toThrow(BundleError);
  });
});

describe('encode / decode', () => {
  const bundle: Bundle = {
    formatVersion: BUNDLE_FORMAT_VERSION,
    createdAt: 42,
    tables: {
      books: [book('b1', 2)],
      pageInk: [base('i1', 3, { bookId: 'b1', page: 0, strokes: new Uint8Array([1, 2, 250]) })],
    },
    unknownTables: {},
    files: [{ id: 'f1', bytes: new Uint8Array([9, 8, 7]) }],
  };

  it('round-trips, binary fields included', () => {
    expect(decodeBundle(encodeBundle(bundle))).toEqual(bundle);
  });

  it('keeps tables from a newer version as they are', () => {
    const text = encodeBundle({
      ...bundle,
      formatVersion: BUNDLE_FORMAT_VERSION + 1,
      unknownTables: { flashcards: [{ id: 'x', front: 'F = ma' }] },
    });
    const back = decodeBundle(text);
    expect(back.formatVersion).toBe(BUNDLE_FORMAT_VERSION + 1);
    expect(back.unknownTables).toEqual({ flashcards: [{ id: 'x', front: 'F = ma' }] });
    expect(back.tables.books).toHaveLength(1);
    // And they go out again in the next export.
    expect(decodeBundle(encodeBundle(back)).unknownTables).toEqual(back.unknownTables);
  });

  it('rejects what is not a bundle', () => {
    expect(() => decodeBundle('nope')).toThrow(BundleError);
    expect(() => decodeBundle('{"format":"other","formatVersion":1,"tables":{}}')).toThrow(
      BundleError,
    );
    expect(() =>
      decodeBundle('{"format":"reader.bookdata","formatVersion":0,"tables":{}}'),
    ).toThrow(BundleError);
    expect(() => decodeBundle('{"format":"reader.bookdata","formatVersion":1}')).toThrow(
      BundleError,
    );
  });

  it('drops malformed files and non-array tables', () => {
    const back = decodeBundle(
      '{"format":"reader.bookdata","formatVersion":1,"tables":{"books":5},"files":[{"id":1}]}',
    );
    expect(back.tables).toEqual({});
    expect(back.files).toEqual([]);
  });
});

describe('mergeBundle', () => {
  it('matches books by content and rewrites references to the local id', () => {
    const local = { books: [book('mine', 5, { handleKey: 'h1', lastPosition: { page: 9 } })] };
    const incoming = {
      books: [book('theirs', 9, { title: 'Robotics, 2nd ed.', handleKey: 'h2' })],
      pageInk: [base('ink', 3, { bookId: 'theirs', page: 4, strokes: new Uint8Array([1]) })],
      equationNotes: [base('n', 3, { bookId: 'theirs', label: '4.43', text: 'x', ink: null })],
      settings: [base('s', 3, { scope: 'book', scopeId: 'theirs', values: {} })],
      folderItems: [base('fi', 3, { folderId: 'f', kind: 'book', refId: 'theirs', order: 0 })],
      notebookPages: [
        base('p', 3, {
          notebookId: 'nb',
          index: 0,
          strokes: new Uint8Array(0),
          textBoxes: [],
          embeds: [
            {
              kind: 'equation',
              bookId: 'theirs',
              page: 1,
              bbox: [0, 0, 1, 1],
              x: 0,
              y: 0,
              w: 1,
              h: 1,
            },
          ],
        }),
      ],
    };
    const { writes, idMap } = mergeBundle(local, incoming);
    expect(idMap.get('theirs')).toBe('mine');
    // The newer title comes; this device's handle and place stay.
    expect(writes.books).toEqual([
      expect.objectContaining({
        id: 'mine',
        title: 'Robotics, 2nd ed.',
        handleKey: 'h1',
        lastPosition: { page: 9 },
      }),
    ]);
    expect(writes.pageInk?.[0]).toMatchObject({ bookId: 'mine' });
    expect(writes.equationNotes?.[0]).toMatchObject({ bookId: 'mine' });
    expect(writes.settings?.[0]).toMatchObject({ scopeId: 'mine' });
    expect(writes.folderItems?.[0]).toMatchObject({ refId: 'mine' });
    expect(
      (writes.notebookPages?.[0] as unknown as { embeds: { bookId: string }[] }).embeds[0]?.bookId,
    ).toBe('mine');
  });

  it('a book only on the other device arrives without its file handle or thumbnail', () => {
    const { writes, idMap } = mergeBundle(
      { books: [book('mine', 5, { sha256: 'other', fingerprint: 'other' })] },
      { books: [book('theirs', 1, { handleKey: 'h2', thumbnail: { size: 1 } })] },
    );
    expect(idMap.size).toBe(0);
    expect(writes.books).toHaveLength(1);
    expect(writes.books?.[0]).toMatchObject({ id: 'theirs', handleKey: null });
    expect(writes.books?.[0]).not.toHaveProperty('thumbnail');
  });

  it('matches by fingerprint while a hash is missing', () => {
    const { idMap } = mergeBundle(
      { books: [book('mine', 5, { sha256: null })] },
      { books: [book('theirs', 1)] },
    );
    expect(idMap.get('theirs')).toBe('mine');
  });

  it('matches stored files by hash: images and their ink', () => {
    const file = (id: string) =>
      base(id, 1, { hash: 'h', name: 'board.png', mime: 'image/png', size: 3, storageKey: id });
    const { writes, idMap } = mergeBundle(
      { storedFiles: [file('mine')] },
      {
        storedFiles: [file('theirs')],
        folderItems: [base('fi', 2, { folderId: 'f', kind: 'image', refId: 'theirs', order: 0 })],
        pageInk: [base('ink', 2, { bookId: 'theirs', page: 0, strokes: new Uint8Array([1]) })],
      },
    );
    expect(idMap.get('theirs')).toBe('mine');
    expect(writes.storedFiles).toBeUndefined();
    expect(writes.folderItems?.[0]).toMatchObject({ refId: 'mine' });
    expect(writes.pageInk?.[0]).toMatchObject({ bookId: 'mine' });
  });

  // Last write wins, per record; tombstones are records too.
  const cases: {
    name: string;
    local: number | null;
    incoming: number;
    incomingDeleted?: boolean;
    written: boolean;
  }[] = [
    { name: 'new on the other device', local: null, incoming: 5, written: true },
    { name: 'newer there', local: 5, incoming: 9, written: true },
    { name: 'newer here', local: 9, incoming: 5, written: false },
    { name: 'same time: ours stays', local: 5, incoming: 5, written: false },
    { name: 'deleted there, later', local: 5, incoming: 9, incomingDeleted: true, written: true },
    {
      name: 'deleted there, earlier',
      local: 9,
      incoming: 5,
      incomingDeleted: true,
      written: false,
    },
  ];
  for (const c of cases) {
    it(`last write wins: ${c.name}`, () => {
      const marker = (t: number, deleted = false) => ({
        ...base('m', t, {
          bookId: 'b',
          name: 'Ch. 4',
          colorSlot: 0,
          order: 0,
          page: 1,
          pageOffset: 0,
          zoom: 1,
        }),
        deleted,
      });
      const { writes } = mergeBundle(
        { markers: c.local === null ? [] : [marker(c.local)] },
        { markers: [marker(c.incoming, c.incomingDeleted)] },
      );
      expect(writes.markers?.length ?? 0).toBe(c.written ? 1 : 0);
      if (c.written) expect(writes.markers?.[0]?.deleted).toBe(!!c.incomingDeleted);
    });
  }

  it('the same page ink under two ids: the newer one keeps the local id', () => {
    const ink = (id: string, t: number, byte: number) =>
      base(id, t, { bookId: 'b', page: 2, strokes: new Uint8Array([byte]) });
    const newer = mergeBundle({ pageInk: [ink('here', 5, 1)] }, { pageInk: [ink('there', 9, 2)] });
    expect(newer.writes.pageInk).toEqual([
      expect.objectContaining({ id: 'here', strokes: new Uint8Array([2]) }),
    ]);
    const older = mergeBundle({ pageInk: [ink('here', 9, 1)] }, { pageInk: [ink('there', 5, 2)] });
    expect(older.writes.pageInk).toBeUndefined();
  });

  it('a live local row wins the natural key over a tombstone', () => {
    const item = (id: string, t: number, deleted: boolean) => ({
      ...base(id, t, { folderId: 'f', kind: 'notebook', refId: 'nb', order: 0 }),
      deleted,
    });
    const { writes } = mergeBundle(
      { folderItems: [item('live', 5, false), item('dead', 6, true)] },
      { folderItems: [item('theirs', 9, false)] },
    );
    expect(writes.folderItems).toEqual([expect.objectContaining({ id: 'live' })]);
  });

  it('merging a bundle into itself changes nothing; skips rows that are not records', () => {
    const tables = {
      books: [book('b', 5)],
      markers: [base('m', 5, { bookId: 'b' })],
    };
    expect(mergeBundle(tables, tables).writes).toEqual({});
    const { skipped } = mergeBundle({}, { markers: [{ id: 3 }, null, base('', 1)] });
    expect(skipped).toBe(3);
  });

  it('two diverged copies converge: merging each way gives the same records', () => {
    const a = {
      markers: [base('m1', 5, { name: 'A' }), base('m2', 9, { name: 'A2' })],
    };
    const b = {
      markers: [
        base('m1', 7, { name: 'B' }),
        base('m2', 3, { name: 'B2' }),
        base('m3', 1, { name: 'B3' }),
      ],
    };
    const apply = (mine: typeof a, theirs: typeof b) => {
      const out = new Map(mine.markers.map((r) => [r.id, r as unknown]));
      for (const r of mergeBundle(mine, theirs).writes.markers ?? []) out.set(r.id, r);
      return [...out.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([, r]) => r);
    };
    expect(apply(a, b)).toEqual(apply(b, a));
    expect(apply(a, b).map((r) => (r as { name: string }).name)).toEqual(['B', 'A2', 'B3']);
  });
});
