/**
 * Migration tests. The pattern for every future schema version N (CLAUDE.md "Schema changes"):
 *
 *   1. Open `new ReaderDB(name, { upToVersion: N - 1 })` and write rows in version N-1's shape
 *      (as plain objects, since the current TypeScript types already describe version N).
 *   2. Close it, open `new ReaderDB(name)` (current version), and assert the upgraded rows.
 *   3. Also assert that tombstones and unknown fields survive the upgrade.
 *
 * The version-1 tests below are the template, plus guards on the schema list itself.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { Dexie } from 'dexie';
import { createRepositories } from './repositories.ts';
import { CURRENT_VERSION, ReaderDB, SCHEMA } from './schema.ts';
import { bookData, testEnv, uniqueDbName } from './test-utils.ts';

const opened: Dexie[] = [];
const track = <T extends Dexie>(db: T) => (opened.push(db), db);

afterEach(async () => {
  for (const db of opened.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});

describe('schema list', () => {
  it('versions are strictly increasing integers starting at 1', () => {
    const versions = SCHEMA.map((v) => v.version);
    expect(versions[0]).toBe(1);
    versions.forEach((v, i) => {
      expect(Number.isInteger(v)).toBe(true);
      if (i > 0) expect(v).toBeGreaterThan(versions[i - 1]!);
    });
    expect(CURRENT_VERSION).toBe(versions.at(-1));
  });

  it('version 1 is frozen (released schema: change it only by adding a version)', () => {
    expect(SCHEMA[0]!.stores).toMatchInlineSnapshot(`
      {
        "books": "id, fingerprint, sha256, lastOpenedAt, *folderIds",
        "equationIndex": "id, &bookId",
        "equationNotes": "id, bookId, [bookId+label], updatedAt",
        "equationOverrides": "id, bookId, [bookId+label]",
        "markers": "id, bookId",
        "pageInk": "id, bookId, &[bookId+page]",
        "returnPoints": "id, &bookId",
        "settings": "id, &[scope+scopeId]",
        "workspaces": "id, &bookId",
      }
    `);
  });

  it('version 2 adds the study-folder tables (T2.4.1) and nothing else', () => {
    expect(SCHEMA[1]).toMatchObject({ version: 2 });
    expect(SCHEMA[1]!.stores).toMatchInlineSnapshot(`
      {
        "folderItems": "id, folderId, refId, [folderId+refId]",
        "folders": "id, order",
        "notebookPages": "id, notebookId, [notebookId+index]",
        "notebooks": "id, folderId",
        "storedFiles": "id, &hash",
      }
    `);
  });

  it('every v1 table from PLAN.md §7 exists', async () => {
    const db = track(new ReaderDB(uniqueDbName()));
    await db.open();
    expect(db.tables.map((t) => t.name).sort()).toEqual([
      'books',
      'equationIndex',
      'equationNotes',
      'equationOverrides',
      'folderItems',
      'folders',
      'foreignRecords',
      'markers',
      'notebookPages',
      'notebooks',
      'pageInk',
      'returnPoints',
      'settings',
      'storedFiles',
      'workspaces',
    ]);
    expect(db.verno).toBe(CURRENT_VERSION);
  });
});

describe('upgrading from version 1 (template for later versions)', () => {
  it('keeps every row, including tombstones and fields this version does not know', async () => {
    const name = uniqueDbName();
    const old = track(new ReaderDB(name, { upToVersion: 1 }));
    const env = testEnv();
    const repos = createRepositories(old, env);
    const book = await repos.books.create(bookData({ folderIds: ['f1'] }));
    const gone = await repos.books.create(bookData({ fingerprint: 'gone' }));
    await repos.books.delete(gone.id);
    // A row written by a newer app version (e.g. imported from a bundle) with an extra field.
    await old.table('markers').put({
      id: 'm1',
      createdAt: 1,
      updatedAt: 1,
      deleted: false,
      bookId: book.id,
      name: 'x',
      colorSlot: 0,
      order: 0,
      page: 0,
      pageOffset: 0,
      zoom: 1,
      futureField: 'keep me',
    });
    old.close();

    const current = track(new ReaderDB(name));
    const r = createRepositories(current, env);
    expect(await r.books.get(book.id)).toEqual(book);
    expect((await r.books.allIncludingDeleted()).find((b) => b.id === gone.id)?.deleted).toBe(true);
    expect(await current.table('markers').get('m1')).toMatchObject({ futureField: 'keep me' });
    // Multi-entry index on folderIds works on migrated data (v2 folders rely on it).
    expect(await current.books.where('folderIds').equals('f1').count()).toBe(1);
  });
});

describe('upgrading from version 1 to 2 (study folders, T2.4.1)', () => {
  it('keeps every v1 row and starts the folder tables empty and usable', async () => {
    const name = uniqueDbName();
    const old = track(new ReaderDB(name, { upToVersion: 1 }));
    const env = testEnv();
    const v1 = createRepositories(old, env);
    const book = await v1.books.create(bookData());
    const note = await v1.equationNotes.saveText(book.id, '3.6', 'kept');
    const ink = await v1.pageInk.save(book.id, 4, new Uint8Array([1, 2, 3]));
    const gone = await v1.markers.create({
      bookId: book.id,
      name: 'gone',
      colorSlot: 0,
      order: 0,
      page: 0,
      pageOffset: 0,
      zoom: 1,
    });
    await v1.markers.delete(gone.id);
    old.close();

    const current = track(new ReaderDB(name));
    await current.open();
    expect(current.verno).toBeGreaterThanOrEqual(2); // opened at the current version
    const r = createRepositories(current, env);
    expect(await r.books.get(book.id)).toEqual(book);
    expect(await r.equationNotes.forLabel(book.id, '3.6')).toEqual(note);
    expect(await r.pageInk.forPage(book.id, 4)).toEqual(ink);
    expect((await r.markers.allIncludingDeleted())[0]?.deleted).toBe(true);
    expect(await r.folders.ordered()).toEqual([]);
    const f = await r.folders.createNamed('Robotics', 2);
    await r.folderItems.add(f.id, 'book', book.id);
    expect((await r.folderItems.forFolder(f.id)).map((i) => i.refId)).toEqual([book.id]);
  });
});

describe('upgrading from version 2 to 3 (bundle foreign records, T2.6.1b)', () => {
  it('keeps every v2 row and starts foreignRecords empty and usable', async () => {
    const name = uniqueDbName();
    const old = track(new ReaderDB(name, { upToVersion: 2 }));
    const env = testEnv();
    const v2 = createRepositories(old, env);
    const book = await v2.books.create(bookData());
    const folder = await v2.folders.createNamed('Robotics', 1);
    await v2.folderItems.add(folder.id, 'book', book.id);
    const nb = await v2.notebooks.createIn(folder.id, {
      title: 'N',
      template: 'grid',
      pageSize: [595, 842],
    });
    old.close();

    const current = track(new ReaderDB(name));
    await current.open();
    expect(current.verno).toBe(3);
    const r = createRepositories(current, env);
    expect(await r.books.get(book.id)).toEqual(book);
    expect(await r.notebooks.get(nb.id)).toEqual(nb);
    expect((await r.folderItems.forFolder(folder.id)).map((i) => i.kind)).toEqual([
      'book',
      'notebook',
    ]);
    expect(await current.foreignRecords.count()).toBe(0);
    await current.foreignRecords.put({
      id: 'flashcards/c1',
      table: 'flashcards',
      row: { id: 'c1' },
      createdAt: 1,
      updatedAt: 1,
      deleted: false,
    });
    expect(await current.foreignRecords.where('table').equals('flashcards').count()).toBe(1);
  });
});
