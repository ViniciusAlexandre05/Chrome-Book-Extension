import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRepositories, NotFoundError, type Repositories } from './repositories.ts';
import { ReaderDB } from './schema.ts';
import { bookData, testEnv, uniqueDbName } from './test-utils.ts';

let db: ReaderDB;
let repos: Repositories;
let env: ReturnType<typeof testEnv>;

beforeEach(() => {
  env = testEnv();
  db = new ReaderDB(uniqueDbName());
  repos = createRepositories(db, env);
});

afterEach(async () => {
  await db.delete();
});

describe('Repository (generic CRUD + tombstones)', () => {
  it('creates, reads, updates', async () => {
    const book = await repos.books.create(bookData());
    expect(await repos.books.get(book.id)).toEqual(book);
    env.advance(10);
    const updated = await repos.books.update(book.id, { title: 'Robotics' });
    expect(updated).toMatchObject({ title: 'Robotics', updatedAt: book.updatedAt + 10 });
    expect(await repos.books.get(book.id)).toEqual(updated);
  });

  it('delete tombstones: the row stays, reads skip it', async () => {
    const book = await repos.books.create(bookData());
    env.advance(1);
    await repos.books.delete(book.id);
    expect(await repos.books.get(book.id)).toBeUndefined();
    expect(await repos.books.all()).toEqual([]);
    const raw = await repos.books.allIncludingDeleted();
    expect(raw).toHaveLength(1);
    expect(raw[0]).toMatchObject({ id: book.id, deleted: true, updatedAt: book.updatedAt + 1 });
  });

  it('delete of a missing or already deleted record is a no-op', async () => {
    await expect(repos.books.delete('nope')).resolves.toBeUndefined();
    const book = await repos.books.create(bookData());
    await repos.books.delete(book.id);
    const [once] = await repos.books.allIncludingDeleted();
    env.advance(100);
    await repos.books.delete(book.id);
    const [twice] = await repos.books.allIncludingDeleted();
    expect(twice!.updatedAt).toBe(once!.updatedAt);
  });

  it('update refuses missing and deleted records', async () => {
    await expect(repos.books.update('nope', { title: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    const book = await repos.books.create(bookData());
    await repos.books.delete(book.id);
    await expect(repos.books.update(book.id, { title: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('putRaw keeps timestamps (import); purge hard-deletes', async () => {
    const book = await repos.books.create(bookData());
    const imported = { ...book, title: 'From tablet', updatedAt: 99_999 };
    await repos.books.putRaw(imported);
    expect(await repos.books.get(book.id)).toEqual(imported);
    await repos.books.purge(book.id);
    expect(await repos.books.allIncludingDeleted()).toEqual([]);
  });

  it('stores binary ink and nested geometry intact', async () => {
    const book = await repos.books.create(bookData());
    const strokes = new Uint8Array([1, 2, 3, 250]);
    await repos.pageInk.save(book.id, 2, strokes);
    const ink = await repos.pageInk.forPage(book.id, 2);
    expect(ink?.strokes).toBeInstanceOf(Uint8Array);
    expect([...ink!.strokes]).toEqual([1, 2, 3, 250]);
    expect((await repos.books.get(book.id))?.pageSizes[1]).toEqual([612, 792]);
  });
});

describe('BooksRepository', () => {
  it('finds books by fingerprint and sha256, ignoring tombstones', async () => {
    const a = await repos.books.create(bookData({ fingerprint: 'fa', sha256: 'sa' }));
    const gone = await repos.books.create(bookData({ fingerprint: 'fb', sha256: 'sb' }));
    await repos.books.delete(gone.id);
    expect((await repos.books.byFingerprint('fa'))?.id).toBe(a.id);
    expect((await repos.books.bySha256('sa'))?.id).toBe(a.id);
    expect(await repos.books.byFingerprint('fb')).toBeUndefined();
    expect(await repos.books.bySha256('sb')).toBeUndefined();
  });

  it('lists recent books, newest first, skipping deleted ones, up to a limit', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++)
      ids.push(
        (await repos.books.create(bookData({ lastOpenedAt: i * 100, fingerprint: `f${i}` }))).id,
      );
    await repos.books.delete(ids[3]!);
    const recent = await repos.books.recent(3);
    expect(recent.map((b) => b.lastOpenedAt)).toEqual([400, 200, 100]);
  });
});

describe('book-scoped repositories', () => {
  it('forBook returns live records of that book only; deleteForBook tombstones them', async () => {
    const m1 = await repos.markers.create({
      bookId: 'a',
      name: 'p. 1',
      colorSlot: 0,
      order: 1,
      page: 0,
      pageOffset: 0,
      zoom: 1,
    });
    await repos.markers.create({
      bookId: 'a',
      name: 'p. 9',
      colorSlot: 1,
      order: 0,
      page: 8,
      pageOffset: 0,
      zoom: 1,
    });
    await repos.markers.create({
      bookId: 'b',
      name: 'other',
      colorSlot: 0,
      order: 0,
      page: 0,
      pageOffset: 0,
      zoom: 1,
    });
    expect((await repos.markers.forBook('a')).map((m) => m.name)).toEqual(['p. 9', 'p. 1']); // by order
    await repos.markers.delete(m1.id);
    expect(await repos.markers.forBook('a')).toHaveLength(1);
    await repos.markers.deleteForBook('a');
    expect(await repos.markers.forBook('a')).toEqual([]);
    expect(await repos.markers.forBook('b')).toHaveLength(1);
    expect((await repos.markers.allIncludingDeleted()).filter((m) => m.deleted)).toHaveLength(2);
  });

  it('page ink: one record per page, revived after erase, concurrent saves never duplicate', async () => {
    const first = await repos.pageInk.save('a', 5, new Uint8Array([1]));
    env.advance(1);
    const second = await repos.pageInk.save('a', 5, new Uint8Array([2]));
    expect(second.id).toBe(first.id);
    await repos.pageInk.delete(first.id);
    expect(await repos.pageInk.forPage('a', 5)).toBeUndefined();
    const revived = await repos.pageInk.save('a', 5, new Uint8Array([3]));
    expect(revived).toMatchObject({ id: first.id, deleted: false });
    await Promise.all([1, 2, 3, 4].map((n) => repos.pageInk.save('a', 7, new Uint8Array([n]))));
    expect((await repos.pageInk.allIncludingDeleted()).filter((r) => r.page === 7)).toHaveLength(1);
    await repos.pageInk.save('a', 1, new Uint8Array([9]));
    expect(await repos.pageInk.inkedPages('a')).toEqual([1, 5, 7]);
  });

  it('equation notes: one per label, autosave updates in place', async () => {
    const n1 = await repos.equationNotes.saveText('a', '3.6', 'rotation');
    env.advance(500);
    const n2 = await repos.equationNotes.saveText('a', '3.6', 'rotation matrix');
    expect(n2).toMatchObject({ id: n1.id, text: 'rotation matrix', updatedAt: n1.updatedAt + 500 });
    expect((await repos.equationNotes.forLabel('a', '3.6'))?.text).toBe('rotation matrix');
    expect(await repos.equationNotes.forLabel('a', '3.7')).toBeUndefined();
    await repos.equationNotes.delete(n1.id);
    const n3 = await repos.equationNotes.saveText('a', '3.6', 'again');
    expect(n3).toMatchObject({ id: n1.id, deleted: false });
  });

  it('equation notes: handwriting (T2.3.2) is saved beside the text, each keeps the other', async () => {
    const ink = new Uint8Array([1, 2, 3]);
    const n1 = await repos.equationNotes.saveInk('a', '4.1', ink);
    expect(n1).toMatchObject({ text: '', ink });
    const n2 = await repos.equationNotes.saveText('a', '4.1', 'see sketch');
    expect(n2).toMatchObject({ id: n1.id, text: 'see sketch', ink });
    const n3 = await repos.equationNotes.saveInk('a', '4.1', null);
    expect(n3).toMatchObject({ id: n1.id, text: 'see sketch', ink: null });
  });

  it('markers: bar order saved in one go, only changed rows touched', async () => {
    const mk = (name: string, order: number) =>
      repos.markers.create({
        bookId: 'a',
        name,
        colorSlot: 0,
        order,
        page: 1,
        pageOffset: 0,
        zoom: 1,
      });
    const a = await mk('a', 0);
    const b = await mk('b', 1);
    const c = await mk('c', 2);
    env.advance(100);
    const written = await repos.markers.saveOrder([c, a, b]);
    expect(written.map((m) => m.name)).toEqual(['c', 'a', 'b']);
    expect((await repos.markers.forBook('a')).map((m) => m.name)).toEqual(['c', 'a', 'b']);
    const [c2, a2] = await repos.markers.forBook('a');
    // Only what moved is written: swapping the first two leaves b alone.
    const again = await repos.markers.saveOrder([a2!, c2!, (await repos.markers.get(b.id))!]);
    expect(again.map((m) => m.name)).toEqual(['a', 'c']);
  });

  it('putKnown / deleteKnown write a held record in one request', async () => {
    const m = await repos.markers.create({
      bookId: 'a',
      name: 'p. 3',
      colorSlot: 0,
      order: 0,
      page: 2,
      pageOffset: 0,
      zoom: 1,
    });
    env.advance(50);
    const renamed = await repos.markers.putKnown(m, { name: 'Jacobian' });
    expect(renamed).toMatchObject({ id: m.id, name: 'Jacobian', updatedAt: m.updatedAt + 50 });
    expect((await repos.markers.get(m.id))?.name).toBe('Jacobian');
    await repos.markers.deleteKnown(renamed);
    expect(await repos.markers.get(m.id)).toBeUndefined();
    expect((await repos.markers.allIncludingDeleted())[0]).toMatchObject({
      deleted: true,
      name: 'Jacobian',
    });
  });

  it('crop overrides: one per (label, page), saved in place, reset by tombstone', async () => {
    const o1 = await repos.equationOverrides.saveCrop('a', '2.1', 30, [10, 20, 300, 60]);
    env.advance(100);
    const o2 = await repos.equationOverrides.saveCrop('a', '2.1', 30, [12, 20, 300, 64]);
    expect(o2).toMatchObject({ id: o1.id, bbox: [12, 20, 300, 64] });
    // Same label on another page (duplicate labels) is a separate override.
    const other = await repos.equationOverrides.saveCrop('a', '2.1', 90, [0, 0, 50, 50]);
    expect(other.id).not.toBe(o1.id);
    expect(await repos.equationOverrides.forBook('a')).toHaveLength(2);
    await repos.equationOverrides.removeCrop('a', '2.1', 30);
    expect((await repos.equationOverrides.forBook('a')).map((o) => o.page)).toEqual([90]);
    // Saving again revives the tombstone instead of adding a row.
    const o3 = await repos.equationOverrides.saveCrop('a', '2.1', 30, [1, 1, 40, 40]);
    expect(o3).toMatchObject({ id: o1.id, deleted: false });
    expect(await repos.equationOverrides.allIncludingDeleted()).toHaveLength(2);
  });

  it('equation overrides by label (several boxes allowed, e.g. a label on two pages)', async () => {
    await repos.equationOverrides.create({
      bookId: 'a',
      label: '2.1',
      page: 3,
      bbox: [10, 20, 300, 60],
    });
    await repos.equationOverrides.create({
      bookId: 'a',
      label: '2.1',
      page: 40,
      bbox: [10, 20, 300, 60],
    });
    expect(await repos.equationOverrides.forLabel('a', '2.1')).toHaveLength(2);
  });

  it('equation index, return point and workspace are single per book (upsert)', async () => {
    const idx = await repos.equationIndex.save({
      bookId: 'a',
      indexVersion: 1,
      entries: [],
      style: null,
      indexedPages: [],
    });
    const idx2 = await repos.equationIndex.save({
      bookId: 'a',
      indexVersion: 1,
      entries: [{ label: '1.1', page: 0, bbox: [1, 2, 3, 4], confidence: 1 }],
      style: { side: 'right' },
      indexedPages: [0],
    });
    expect(idx2.id).toBe(idx.id);
    expect((await repos.equationIndex.getForBook('a'))?.entries).toHaveLength(1);

    const rp = await repos.returnPoints.set({ bookId: 'a', page: 3, pageOffset: 0.5, zoom: 1.25 });
    expect(
      (await repos.returnPoints.set({ bookId: 'a', page: 9, pageOffset: 0, zoom: 1 })).id,
    ).toBe(rp.id);
    expect((await repos.returnPoints.getForBook('a'))?.page).toBe(9);

    await repos.workspaces.save({
      bookId: 'a',
      layout: '2h',
      panes: [
        { kind: 'pdf', position: { page: 1, pageOffset: 0, zoom: 1 } },
        { kind: 'pdf', position: { page: 50, pageOffset: 0.3, zoom: 1.5 } },
      ],
      focusedPane: 1,
      openEquationWindows: [{ label: '3.6', x: 10, y: 10, width: 400, height: 200, z: 1 }],
    });
    expect((await repos.workspaces.getForBook('a'))?.panes[1]?.position.page).toBe(50);
  });
});

describe('study folders (T2.4.1)', () => {
  it('folders: created in order, listed by order, opened, deleted with their items (not the books)', async () => {
    const a = await repos.folders.createNamed('Robotics', 1);
    const b = await repos.folders.createNamed('Calculus', 3);
    expect(a.order).toBeLessThan(b.order);
    expect((await repos.folders.ordered()).map((f) => f.name)).toEqual(['Robotics', 'Calculus']);
    env.advance(10);
    const opened = await repos.folders.opened(a.id);
    expect(opened.lastOpenedAt).toBe(env.now());

    const book = await repos.books.create(bookData());
    await repos.folderItems.add(a.id, 'book', book.id);
    await repos.folderItems.add(b.id, 'book', book.id);
    await repos.folders.deleteWithItems(a.id);
    expect((await repos.folders.ordered()).map((f) => f.name)).toEqual(['Calculus']);
    expect(await repos.folderItems.forFolder(a.id)).toEqual([]);
    expect(await repos.folderItems.foldersOf(book.id)).toEqual([b.id]); // still in the other one
    expect(await repos.books.get(book.id)).toBeDefined(); // a folder never owns the book
    // Tombstones, not hard deletes (CLAUDE.md data safety).
    expect((await repos.folderItems.allIncludingDeleted()).some((i) => i.deleted)).toBe(true);
  });

  it('folder items: one per (folder, thing), in order; removing and re-adding revives', async () => {
    const f = await repos.folders.createNamed('Robotics', 0);
    const one = await repos.folderItems.add(f.id, 'book', 'book-1');
    const two = await repos.folderItems.add(f.id, 'image', 'file-1');
    const again = await repos.folderItems.add(f.id, 'book', 'book-1');
    expect(again.id).toBe(one.id);
    expect((await repos.folderItems.forFolder(f.id)).map((i) => i.refId)).toEqual([
      'book-1',
      'file-1',
    ]);
    await repos.folderItems.delete(one.id);
    expect((await repos.folderItems.forFolder(f.id)).map((i) => i.id)).toEqual([two.id]);
    const back = await repos.folderItems.add(f.id, 'book', 'book-1');
    expect(back).toMatchObject({ id: one.id, deleted: false });
    expect(back.order).toBeGreaterThan(two.order); // re-added at the end
  });

  it('stored files: deduplicated by content hash', async () => {
    const data = {
      hash: 'ab12',
      name: 'board.jpg',
      mime: 'image/jpeg',
      size: 10,
      storageKey: 'k1',
    };
    const a = await repos.storedFiles.putByHash(data);
    const b = await repos.storedFiles.putByHash({
      ...data,
      name: 'same-bytes.jpg',
      storageKey: 'k2',
    });
    expect(b.id).toBe(a.id);
    expect(b.storageKey).toBe('k1'); // the bytes already kept are reused
    expect(await repos.storedFiles.byHash('ab12')).toEqual(a);
  });
});

describe('notebooks (T2.5.1)', () => {
  const size: [number, number] = [595, 842];

  it('a new notebook has one empty page and is in its folder', async () => {
    const f = await repos.folders.createNamed('Robotics', 0);
    const nb = await repos.notebooks.createIn(f.id, {
      title: 'Lecture',
      template: 'lined',
      pageSize: size,
    });
    const pages = await repos.notebookPages.forNotebook(nb.id);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({ index: 0, textBoxes: [], embeds: [] });
    expect(pages[0]!.strokes.length).toBe(0);
    const items = await repos.folderItems.forFolder(f.id);
    expect(items).toMatchObject([{ kind: 'notebook', refId: nb.id }]);
  });

  it('saves strokes per page, keeping the rest of the page', async () => {
    const f = await repos.folders.createNamed('R', 0);
    const nb = await repos.notebooks.createIn(f.id, {
      title: 'N',
      template: 'blank',
      pageSize: size,
    });
    await repos.notebookPages.saveStrokes(nb.id, 0, new Uint8Array([1, 2, 3]));
    const page = await repos.notebookPages.at(nb.id, 0);
    expect([...(page?.strokes ?? [])]).toEqual([1, 2, 3]);
    expect(page?.textBoxes).toEqual([]);
    expect(await repos.notebookPages.forNotebook(nb.id)).toHaveLength(1); // no second record
  });

  it('saves text boxes per page, keeping the ink', async () => {
    const f = await repos.folders.createNamed('R', 0);
    const nb = await repos.notebooks.createIn(f.id, {
      title: 'N',
      template: 'blank',
      pageSize: size,
    });
    await repos.notebookPages.saveStrokes(nb.id, 0, new Uint8Array([7]));
    const box = { id: 'b', x: 10, y: 20, w: 200, h: 20, text: 'F = ma' };
    await repos.notebookPages.saveTextBoxes(nb.id, 0, [box]);
    const page = await repos.notebookPages.at(nb.id, 0);
    expect(page?.textBoxes).toEqual([box]);
    expect([...(page?.strokes ?? [])]).toEqual([7]);
    // A page a lost write dropped is re-created with its text.
    await repos.notebookPages.saveTextBoxes(nb.id, 3, [box]);
    expect((await repos.notebookPages.at(nb.id, 3))?.textBoxes).toEqual([box]);
  });

  it('saves embeds per page, keeping ink and text', async () => {
    const f = await repos.folders.createNamed('R', 0);
    const nb = await repos.notebooks.createIn(f.id, {
      title: 'N',
      template: 'blank',
      pageSize: size,
    });
    const box = { id: 'b', x: 10, y: 20, w: 200, h: 20, text: 'F = ma' };
    await repos.notebookPages.saveTextBoxes(nb.id, 0, [box]);
    const embed = {
      kind: 'equation' as const,
      bookId: 'book',
      page: 73,
      bbox: [1, 2, 3, 4] as [number, number, number, number],
      label: '3.6',
      x: 10,
      y: 10,
      w: 100,
      h: 30,
    };
    await repos.notebookPages.saveEmbeds(nb.id, 0, [embed]);
    const page = await repos.notebookPages.at(nb.id, 0);
    expect(page?.embeds).toEqual([embed]);
    expect(page?.textBoxes).toEqual([box]);
  });

  it('inserts and removes pages, shifting the others', async () => {
    const f = await repos.folders.createNamed('R', 0);
    const nb = await repos.notebooks.createIn(f.id, {
      title: 'N',
      template: 'grid',
      pageSize: size,
    });
    await repos.notebookPages.saveStrokes(nb.id, 0, new Uint8Array([0]));
    expect(await repos.notebookPages.insert(nb.id)).toBe(2);
    await repos.notebookPages.saveStrokes(nb.id, 1, new Uint8Array([1]));
    expect(await repos.notebookPages.insert(nb.id, 0)).toBe(3); // new first page
    const marks = async () =>
      (await repos.notebookPages.forNotebook(nb.id)).map((p) => [p.index, p.strokes[0] ?? -1]);
    expect(await marks()).toEqual([
      [0, -1],
      [1, 0],
      [2, 1],
    ]);
    expect(await repos.notebookPages.remove(nb.id, 1)).toBe(2);
    expect(await marks()).toEqual([
      [0, -1],
      [1, 1],
    ]);
    // Tombstoned, not purged.
    expect((await repos.notebookPages.allIncludingDeleted()).filter((p) => p.deleted)).toHaveLength(
      1,
    );
    // Removing a page that isn't there changes nothing.
    expect(await repos.notebookPages.remove(nb.id, 9)).toBe(2);
  });

  it('deleting a notebook tombstones it, its pages and its folder item', async () => {
    const f = await repos.folders.createNamed('R', 0);
    const nb = await repos.notebooks.createIn(f.id, {
      title: 'N',
      template: 'blank',
      pageSize: size,
    });
    await repos.notebookPages.insert(nb.id);
    await repos.notebooks.deleteWithPages(nb.id);
    expect(await repos.notebooks.get(nb.id)).toBeUndefined();
    expect(await repos.notebookPages.forNotebook(nb.id)).toEqual([]);
    expect(await repos.folderItems.forFolder(f.id)).toEqual([]);
    expect((await repos.notebookPages.allIncludingDeleted()).every((p) => p.deleted)).toBe(true);
  });
});

describe('SettingsRepository', () => {
  it('stores one record per level and upserts it', async () => {
    expect(await repos.settings.getLevel('global')).toBeUndefined();
    const g = await repos.settings.saveLevel('global', '', { theme: { preset: 'night' } });
    await repos.settings.saveLevel('book', 'b1', { page: { gap: 0 } });
    const g2 = await repos.settings.saveLevel('global', '', { theme: { preset: 'sepia' } });
    expect(g2.id).toBe(g.id);
    expect(await repos.settings.getLevel('global')).toEqual({ theme: { preset: 'sepia' } });
    expect(await repos.settings.getLevel('book', 'b1')).toEqual({ page: { gap: 0 } });
    expect(await repos.settings.getLevel('book', 'b2')).toBeUndefined();
  });
});

describe('data survives reopening the database', () => {
  it('a new connection sees committed writes', async () => {
    const book = await repos.books.create(bookData());
    await repos.pageInk.save(book.id, 0, new Uint8Array([7]));
    db.close();
    const reopened = new ReaderDB(db.name);
    const r2 = createRepositories(reopened, env);
    expect(await r2.books.get(book.id)).toEqual(book);
    expect([...(await r2.pageInk.forPage(book.id, 0))!.strokes]).toEqual([7]);
    reopened.close();
  });
});
