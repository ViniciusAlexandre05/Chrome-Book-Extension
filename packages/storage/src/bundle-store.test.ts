import { afterEach, describe, expect, it } from 'vitest';
import { decodeBundle, encodeBundle, BUNDLE_FORMAT_VERSION } from '@reader/core';
import { createRepositories } from './repositories.ts';
import { ReaderDB } from './schema.ts';
import { exportTables, importTables, newStoredFiles } from './bundle-store.ts';
import { bookData, testEnv, uniqueDbName } from './test-utils.ts';

const dbs: ReaderDB[] = [];
afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

let devices = 0;
function device() {
  const db = new ReaderDB(uniqueDbName());
  dbs.push(db);
  const env = testEnv(1_000, `0000000${++devices}-0000-4000-8000-`);
  return { db, env, repos: createRepositories(db, env) };
}

/** Through JSON, as a file would carry it. */
const viaFile = (t: Awaited<ReturnType<typeof exportTables>>) => {
  const b = decodeBundle(
    encodeBundle({ formatVersion: BUNDLE_FORMAT_VERSION, createdAt: 1, ...t, files: [] }),
  );
  return { tables: b.tables, unknownTables: b.unknownTables };
};

describe('bundle export / import', () => {
  it('round-trips into an empty device: identical rows, tombstones included', async () => {
    const pc = device();
    const book = await pc.repos.books.create(bookData());
    await pc.repos.equationNotes.saveText(book.id, '4.43', 'Jacobian');
    await pc.repos.pageInk.save(book.id, 2, new Uint8Array([1, 2, 3]));
    const m = await pc.repos.markers.create({
      bookId: book.id,
      name: 'Ch. 4',
      colorSlot: 1,
      order: 0,
      page: 3,
      pageOffset: 0.2,
      zoom: 1,
    });
    await pc.repos.markers.delete(m.id);
    const folder = await pc.repos.folders.createNamed('Robotics', 2);
    await pc.repos.folderItems.add(folder.id, 'book', book.id);
    const nb = await pc.repos.notebooks.createIn(folder.id, {
      title: 'Lecture',
      template: 'lined',
      pageSize: [595, 842],
    });
    await pc.repos.notebookPages.saveStrokes(nb.id, 0, new Uint8Array([7]));
    await pc.repos.returnPoints.set({ bookId: book.id, page: 1, pageOffset: 0, zoom: 1 });

    const tablet = device();
    const summary = await importTables(tablet.db, viaFile(await exportTables(pc.db)));
    expect(summary.skipped).toBe(0);
    for (const t of [
      'books',
      'equationNotes',
      'pageInk',
      'markers',
      'folders',
      'folderItems',
      'notebooks',
      'notebookPages',
    ] as const) {
      const sort = (rows: { id: string }[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
      const mine = sort((await pc.db.table(t).toArray()) as { id: string }[]);
      const theirs = sort((await tablet.db.table(t).toArray()) as { id: string }[]);
      if (t === 'books') {
        expect(theirs).toEqual(mine.map((b) => ({ ...b, handleKey: null })));
      } else expect(theirs).toEqual(mine);
    }
    expect((await tablet.repos.markers.allIncludingDeleted())[0]?.deleted).toBe(true);
    // Return points stay on their device (§7).
    expect(await tablet.db.returnPoints.count()).toBe(0);
  });

  it('the same book on both devices: notes land on the local book', async () => {
    const pc = device();
    const tablet = device();
    const pcBook = await pc.repos.books.create(bookData());
    const tabBook = await tablet.repos.books.create(bookData());
    expect(pcBook.id).not.toBe(tabBook.id);
    await pc.repos.equationNotes.saveText(pcBook.id, '3.6', 'from the PC');
    await importTables(tablet.db, viaFile(await exportTables(pc.db)));
    expect(await tablet.db.books.count()).toBe(1);
    expect((await tablet.repos.equationNotes.forLabel(tabBook.id, '3.6'))?.text).toBe(
      'from the PC',
    );
  });

  it('keeps tables from a newer app, and exports them again', async () => {
    const tablet = device();
    const incoming = {
      tables: {},
      unknownTables: { flashcards: [{ id: 'c1', front: 'F = ma', updatedAt: 5 }] },
    };
    expect((await importTables(tablet.db, incoming)).kept).toBe(1);
    // A second import of an older copy doesn't overwrite it.
    await importTables(tablet.db, {
      tables: {},
      unknownTables: { flashcards: [{ id: 'c1', front: 'old', updatedAt: 1 }] },
    });
    expect((await exportTables(tablet.db)).unknownTables).toEqual({
      flashcards: [{ id: 'c1', front: 'F = ma', updatedAt: 5 }],
    });
  });

  it('lists the stored files this device needs bytes for', async () => {
    const tablet = device();
    await tablet.repos.storedFiles.putByHash({
      hash: 'have',
      name: 'a.png',
      mime: 'image/png',
      size: 1,
      storageKey: 'k',
    });
    const row = (id: string, hash: string) => ({
      id,
      hash,
      name: 'x.png',
      mime: 'image/png',
      size: 1,
      storageKey: 'elsewhere',
      createdAt: 1,
      updatedAt: 1,
      deleted: false,
    });
    const fresh = await newStoredFiles(tablet.db, {
      storedFiles: [row('a', 'have'), row('b', 'new')],
    });
    expect(fresh.map((f) => f.id)).toEqual(['b']);
  });

  it('a book thumbnail never goes into the bundle', async () => {
    const pc = device();
    const b = await pc.repos.books.create(bookData());
    await pc.db.books.update(b.id, { thumbnail: new Blob([new Uint8Array([1])]) });
    const out = await exportTables(pc.db);
    expect(out.tables.books?.[0]).not.toHaveProperty('thumbnail');
  });
});
