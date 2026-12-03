import type { IndexableType, Table } from 'dexie';
import type {
  BaseRecord,
  Book,
  Embed,
  EquationIndex,
  EquationNote,
  EquationOverride,
  Folder,
  FolderItem,
  FolderItemKind,
  Notebook,
  NotebookPage,
  StoredFile,
  Rect,
  Marker,
  PageInk,
  ReturnPoint,
  SettingsRecord,
  TextBox,
  Workspace,
} from '@reader/core';
import { normalizePageOrder, shiftAfterRemove, shiftForInsert } from '@reader/core';
import {
  defaultEnv,
  newRecord,
  revive,
  softDelete,
  touch,
  type RecordData,
  type RecordEnv,
} from './records.ts';
import type { ReaderDB } from './schema.ts';

export class NotFoundError extends Error {
  constructor(table: string, id: string) {
    super(`${table}: no live record ${id}`);
    this.name = 'NotFoundError';
  }
}

const live = <T extends BaseRecord>(r: T | undefined): T | undefined =>
  r && !r.deleted ? r : undefined;

/**
 * CRUD with tombstones for one table. Reads return live records only; `*IncludingDeleted` and
 * `putRaw` exist for export/import, which must carry tombstones (§8).
 */
export class Repository<T extends BaseRecord> {
  protected readonly table: Table<T, string>;
  protected readonly env: RecordEnv;

  constructor(table: Table<T, string>, env: RecordEnv = defaultEnv) {
    this.table = table;
    this.env = env;
  }

  async create(data: RecordData<T>): Promise<T> {
    const record = newRecord<T>(data, this.env);
    await this.table.add(record);
    return record;
  }

  async get(id: string): Promise<T | undefined> {
    return live(await this.table.get(id));
  }

  async update(id: string, changes: Partial<RecordData<T>>): Promise<T> {
    // Throw outside the transaction: Dexie wraps errors thrown inside it in its own error type.
    const next = await this.table.db.transaction('rw', this.table, async () => {
      const current = live(await this.table.get(id));
      if (!current) return null;
      const updated = touch(current, changes, this.env);
      await this.table.put(updated);
      return updated;
    });
    if (!next) throw new NotFoundError(this.table.name, id);
    return next;
  }

  /**
   * Writes a change to a record the caller already holds, as one request with no read first.
   * A read-then-write transaction started just before the page unloads is aborted between its
   * two steps; a single put issued in the same task still lands (CLAUDE.md "Never lose input").
   * Last write wins, as with `update`.
   */
  async putKnown(current: T, changes: Partial<RecordData<T>>): Promise<T> {
    const next = touch(current, changes, this.env);
    await this.table.put(next);
    return next;
  }

  /** Tombstones a record the caller holds, in one request (see `putKnown`). */
  async deleteKnown(current: T): Promise<void> {
    await this.table.put(softDelete(current, this.env));
  }

  /** Tombstones the record. Deleting a missing or already deleted record is a no-op. */
  async delete(id: string): Promise<void> {
    await this.table.db.transaction('rw', this.table, async () => {
      const current = live(await this.table.get(id));
      if (current) await this.table.put(softDelete(current, this.env));
    });
  }

  async all(): Promise<T[]> {
    return (await this.table.toArray()).filter((r) => !r.deleted);
  }

  async allIncludingDeleted(): Promise<T[]> {
    return this.table.toArray();
  }

  /** Writes a record exactly as given (timestamps included). Import/merge only. */
  async putRaw(record: T): Promise<void> {
    await this.table.put(record);
  }

  /** Hard delete. Only for the explicit "purge" path (CLAUDE.md); everything else tombstones. */
  async purge(id: string): Promise<void> {
    await this.table.delete(id);
  }
}

/** Records that belong to one book. */
export class BookScopedRepository<T extends BaseRecord & { bookId: string }> extends Repository<T> {
  async forBook(bookId: string): Promise<T[]> {
    return (await this.table.where('bookId').equals(bookId).toArray()).filter((r) => !r.deleted);
  }

  /** Tombstones every record of a book (when the book itself is deleted). */
  async deleteForBook(bookId: string): Promise<void> {
    await this.table.db.transaction('rw', this.table, async () => {
      const rows = await this.table.where('bookId').equals(bookId).toArray();
      const next = rows.filter((r) => !r.deleted).map((r) => softDelete(r, this.env));
      await this.table.bulkPut(next);
    });
  }

  /**
   * One record per key (unique index): update it, revive its tombstone, or create it. Runs in one
   * transaction, so two quick saves can't both create a row and trip the unique index.
   */
  protected async upsertBy(index: string, key: IndexableType, data: RecordData<T>): Promise<T> {
    return this.table.db.transaction('rw', this.table, async () => {
      const existing = await this.table.where(index).equals(key).first();
      const next = existing ? revive(existing, data, this.env) : newRecord<T>(data, this.env);
      await this.table.put(next);
      return next;
    });
  }
}

export class BooksRepository extends Repository<Book> {
  async byFingerprint(fingerprint: string): Promise<Book | undefined> {
    return (await this.table.where('fingerprint').equals(fingerprint).toArray()).find(
      (b) => !b.deleted,
    );
  }

  async bySha256(sha256: string): Promise<Book | undefined> {
    return (await this.table.where('sha256').equals(sha256).toArray()).find((b) => !b.deleted);
  }

  /** Most recently opened first (Library page). */
  async recent(limit = 50): Promise<Book[]> {
    const out: Book[] = [];
    await this.table
      .orderBy('lastOpenedAt')
      .reverse()
      .until(() => out.length >= limit)
      .each((b) => {
        if (!b.deleted) out.push(b);
      });
    return out;
  }
}

export class EquationIndexRepository extends BookScopedRepository<EquationIndex> {
  async getForBook(bookId: string): Promise<EquationIndex | undefined> {
    return live(await this.table.where('bookId').equals(bookId).first());
  }

  async save(data: RecordData<EquationIndex>): Promise<EquationIndex> {
    return this.upsertBy('bookId', data.bookId, data);
  }
}

export class EquationOverridesRepository extends BookScopedRepository<EquationOverride> {
  async forLabel(bookId: string, label: string): Promise<EquationOverride[]> {
    return (await this.table.where('[bookId+label]').equals([bookId, label]).toArray()).filter(
      (r) => !r.deleted,
    );
  }

  /**
   * Saves the crop of one equation definition (T1.3.3): one override per (book, label, page),
   * updated in place or revived from its tombstone.
   */
  async saveCrop(
    bookId: string,
    label: string,
    page: number,
    bbox: Rect,
  ): Promise<EquationOverride> {
    return this.table.db.transaction('rw', this.table, async () => {
      const rows = await this.table.where('[bookId+label]').equals([bookId, label]).toArray();
      const same = rows.filter((r) => r.page === page);
      const existing = same.find((r) => !r.deleted) ?? same[0];
      const next = existing
        ? revive(existing, { bbox: [...bbox] }, this.env)
        : newRecord<EquationOverride>({ bookId, label, page, bbox: [...bbox] }, this.env);
      await this.table.put(next);
      return next;
    });
  }

  /** "Reset crop": back to the detected box (or, for a manual equation, removes it). */
  async removeCrop(bookId: string, label: string, page: number): Promise<void> {
    await this.table.db.transaction('rw', this.table, async () => {
      const rows = await this.table.where('[bookId+label]').equals([bookId, label]).toArray();
      const live = rows.filter((r) => r.page === page && !r.deleted);
      await this.table.bulkPut(live.map((r) => softDelete(r, this.env)));
    });
  }
}

export class EquationNotesRepository extends BookScopedRepository<EquationNote> {
  async forLabel(bookId: string, label: string): Promise<EquationNote | undefined> {
    return (await this.table.where('[bookId+label]').equals([bookId, label]).toArray()).find(
      (r) => !r.deleted,
    );
  }

  /** Autosave target (T1.3.4): one note per (book, label). */
  async saveText(bookId: string, label: string, text: string): Promise<EquationNote> {
    return this.upsertNote(bookId, label, { text });
  }

  /** The note's handwriting (T2.3.2), encoded strokes (§5.1); `null` = none. Keeps the text. */
  async saveInk(bookId: string, label: string, ink: Uint8Array | null): Promise<EquationNote> {
    return this.upsertNote(bookId, label, { ink });
  }

  private async upsertNote(
    bookId: string,
    label: string,
    changes: Partial<Pick<EquationNote, 'text' | 'ink'>>,
  ): Promise<EquationNote> {
    return this.table.db.transaction('rw', this.table, async () => {
      const rows = await this.table.where('[bookId+label]').equals([bookId, label]).toArray();
      const existing = rows.find((r) => !r.deleted) ?? rows[0];
      const next = existing
        ? revive(existing, changes, this.env)
        : newRecord<EquationNote>({ bookId, label, text: '', ink: null, ...changes }, this.env);
      await this.table.put(next);
      return next;
    });
  }
}

export class PageInkRepository extends BookScopedRepository<PageInk> {
  async forPage(bookId: string, page: number): Promise<PageInk | undefined> {
    return live(await this.table.where('[bookId+page]').equals([bookId, page]).first());
  }

  async save(bookId: string, page: number, strokes: Uint8Array): Promise<PageInk> {
    return this.upsertBy('[bookId+page]', [bookId, page], { bookId, page, strokes });
  }

  /** Pages of a book that have ink, ascending. */
  async inkedPages(bookId: string): Promise<number[]> {
    return (await this.forBook(bookId)).map((r) => r.page).sort((a, b) => a - b);
  }
}

export class MarkersRepository extends BookScopedRepository<Marker> {
  /** In marker-bar order. */
  override async forBook(bookId: string): Promise<Marker[]> {
    return (await super.forBook(bookId)).sort(
      (a, b) => a.order - b.order || a.createdAt - b.createdAt,
    );
  }

  /**
   * Saves a new bar order (T1.4.3): the caller's markers in their new order; only those whose
   * `order` changes are written, in one request (see `putKnown`).
   */
  async saveOrder(inOrder: readonly Marker[]): Promise<Marker[]> {
    const changed = inOrder.flatMap((m, order) =>
      m.order !== order ? [touch(m, { order }, this.env)] : [],
    );
    await this.table.bulkPut(changed);
    return changed;
  }
}

export class ReturnPointsRepository extends BookScopedRepository<ReturnPoint> {
  async getForBook(bookId: string): Promise<ReturnPoint | undefined> {
    return live(await this.table.where('bookId').equals(bookId).first());
  }

  async set(data: RecordData<ReturnPoint>): Promise<ReturnPoint> {
    return this.upsertBy('bookId', data.bookId, data);
  }
}

export class WorkspacesRepository extends BookScopedRepository<Workspace> {
  async getForBook(bookId: string): Promise<Workspace | undefined> {
    return live(await this.table.where('bookId').equals(bookId).first());
  }

  async save(data: RecordData<Workspace>): Promise<Workspace> {
    return this.upsertBy('bookId', data.bookId, data);
  }
}

// ---- v2 study folders (§9, T2.4.1) ----

const byOrder = <T extends { order: number; createdAt: number }>(a: T, b: T) =>
  a.order - b.order || a.createdAt - b.createdAt;

export class FoldersRepository extends Repository<Folder> {
  constructor(
    table: Table<Folder, string>,
    private readonly items: Table<FolderItem, string>,
    env: RecordEnv = defaultEnv,
  ) {
    super(table, env);
  }

  /** Live folders in card order. */
  async ordered(): Promise<Folder[]> {
    return (await this.all()).sort(byOrder);
  }

  /** A new folder after the others. */
  async createNamed(name: string, colorSlot: number): Promise<Folder> {
    return this.table.db.transaction('rw', this.table, async () => {
      const last = (await this.table.toArray()).reduce((m, f) => Math.max(m, f.order), -1);
      return this.create({ name, colorSlot, order: last + 1, lastOpenedAt: 0 });
    });
  }

  /** The folder was opened now (the home shows "last opened"). */
  async opened(id: string): Promise<Folder> {
    return this.update(id, { lastOpenedAt: this.env.now() });
  }

  /** Tombstones the folder and its items, never the books or files they point to. */
  async deleteWithItems(id: string): Promise<void> {
    await this.table.db.transaction('rw', this.table, this.items, async () => {
      const current = live(await this.table.get(id));
      if (current) await this.table.put(softDelete(current, this.env));
      const rows = await this.items.where('folderId').equals(id).toArray();
      await this.items.bulkPut(rows.filter((r) => !r.deleted).map((r) => softDelete(r, this.env)));
    });
  }
}

export class FolderItemsRepository extends Repository<FolderItem> {
  /** A folder's live items in order. */
  async forFolder(folderId: string): Promise<FolderItem[]> {
    return (await this.table.where('folderId').equals(folderId).toArray())
      .filter((r) => !r.deleted)
      .sort(byOrder);
  }

  /** The folders a book, notebook or file is in. */
  async foldersOf(refId: string): Promise<string[]> {
    return (await this.table.where('refId').equals(refId).toArray())
      .filter((r) => !r.deleted)
      .map((r) => r.folderId);
  }

  /**
   * Puts a thing in a folder, at the end. Already there: unchanged. Removed before: revived at
   * the end. One transaction, so a double tap can't add it twice.
   */
  async add(folderId: string, kind: FolderItemKind, refId: string): Promise<FolderItem> {
    return this.table.db.transaction('rw', this.table, async () => {
      const rows = await this.table.where('folderId').equals(folderId).toArray();
      const same = rows.filter((r) => r.refId === refId);
      const alive = same.find((r) => !r.deleted);
      if (alive) return alive;
      const order = rows.filter((r) => !r.deleted).reduce((m, r) => Math.max(m, r.order), -1) + 1;
      const old = same[0];
      const next = old
        ? revive(old, { kind, order }, this.env)
        : newRecord<FolderItem>({ folderId, kind, refId, order }, this.env);
      await this.table.put(next);
      return next;
    });
  }
}

export class StoredFilesRepository extends Repository<StoredFile> {
  async byHash(hash: string): Promise<StoredFile | undefined> {
    return live(await this.table.where('hash').equals(hash).first());
  }

  /**
   * Keeps one record per content (§9.2 "deduplicated by hash"): the same bytes added again
   * reuse the stored copy (its `storageKey`); a tombstoned one is revived with the new data.
   */
  async putByHash(data: RecordData<StoredFile>): Promise<StoredFile> {
    return this.table.db.transaction('rw', this.table, async () => {
      const existing = await this.table.where('hash').equals(data.hash).first();
      if (existing && !existing.deleted) return existing;
      const next = existing
        ? revive(existing, data, this.env)
        : newRecord<StoredFile>(data, this.env);
      await this.table.put(next);
      return next;
    });
  }
}

/** Notebooks (§9.3, T2.5.1): created inside a folder with a first page, deleted with their pages. */
export class NotebooksRepository extends Repository<Notebook> {
  constructor(
    table: Table<Notebook, string>,
    private readonly pages: Table<NotebookPage, string>,
    private readonly items: Table<FolderItem, string>,
    env: RecordEnv = defaultEnv,
  ) {
    super(table, env);
  }

  /**
   * A new notebook in a folder: the notebook, its first (empty) page and its folder item, in one
   * transaction, so a notebook is never left without a page or outside its folder.
   */
  async createIn(
    folderId: string,
    data: Pick<Notebook, 'title' | 'template' | 'pageSize'>,
  ): Promise<Notebook> {
    return this.table.db.transaction('rw', this.table, this.pages, this.items, async () => {
      const notebook = newRecord<Notebook>({ folderId, ...data }, this.env);
      await this.table.add(notebook);
      await this.pages.add(newRecord<NotebookPage>(emptyPage(notebook.id, 0), this.env));
      const rows = await this.items.where('folderId').equals(folderId).toArray();
      const order = rows.filter((r) => !r.deleted).reduce((m, r) => Math.max(m, r.order), -1) + 1;
      await this.items.add(
        newRecord<FolderItem>({ folderId, kind: 'notebook', refId: notebook.id, order }, this.env),
      );
      return notebook;
    });
  }

  /** Tombstones the notebook, its pages and its folder items (§7: nothing is hard-deleted). */
  async deleteWithPages(id: string): Promise<void> {
    await this.table.db.transaction('rw', this.table, this.pages, this.items, async () => {
      const current = live(await this.table.get(id));
      if (current) await this.table.put(softDelete(current, this.env));
      const pages = await this.pages.where('notebookId').equals(id).toArray();
      await this.pages.bulkPut(pages.filter((r) => !r.deleted).map((r) => softDelete(r, this.env)));
      const items = await this.items.where('refId').equals(id).toArray();
      await this.items.bulkPut(items.filter((r) => !r.deleted).map((r) => softDelete(r, this.env)));
    });
  }
}

const emptyPage = (notebookId: string, index: number) => ({
  notebookId,
  index,
  strokes: new Uint8Array(0),
  textBoxes: [],
  embeds: [],
});

/** A notebook's pages (§9.4: stored per page, like a book's ink). */
export class NotebookPagesRepository extends Repository<NotebookPage> {
  /** Live pages in order (indexes as stored; see `normalizePageOrder`). */
  async forNotebook(notebookId: string): Promise<NotebookPage[]> {
    const rows = await this.table.where('notebookId').equals(notebookId).toArray();
    return normalizePageOrder(rows.filter((r) => !r.deleted));
  }

  /** The live page at `index`, if any. */
  async at(notebookId: string, index: number): Promise<NotebookPage | undefined> {
    const rows = await this.table.where('[notebookId+index]').equals([notebookId, index]).toArray();
    return normalizePageOrder(rows.filter((r) => !r.deleted))[0];
  }

  /**
   * A page's ink (§5.1 format). A page with no live record gets one: ink is only ever saved for
   * a page the view showed, so this re-creates a page an interrupted write lost, never a stray.
   */
  async saveStrokes(notebookId: string, index: number, strokes: Uint8Array): Promise<void> {
    await this.table.db.transaction('rw', this.table, async () => {
      const current = await this.at(notebookId, index);
      await this.table.put(
        current
          ? touch(current, { strokes }, this.env)
          : newRecord<NotebookPage>({ ...emptyPage(notebookId, index), strokes }, this.env),
      );
    });
  }

  /** A page's typed text (T2.5.2); like `saveStrokes`, re-creates a page a lost write dropped. */
  async saveTextBoxes(notebookId: string, index: number, textBoxes: TextBox[]): Promise<void> {
    await this.table.db.transaction('rw', this.table, async () => {
      const current = await this.at(notebookId, index);
      await this.table.put(
        current
          ? touch(current, { textBoxes }, this.env)
          : newRecord<NotebookPage>({ ...emptyPage(notebookId, index), textBoxes }, this.env),
      );
    });
  }

  /** A page's embeds (equations T2.5.4); like `saveStrokes`, re-creates a page a lost write dropped. */
  async saveEmbeds(notebookId: string, index: number, embeds: Embed[]): Promise<void> {
    await this.table.db.transaction('rw', this.table, async () => {
      const current = await this.at(notebookId, index);
      await this.table.put(
        current
          ? touch(current, { embeds }, this.env)
          : newRecord<NotebookPage>({ ...emptyPage(notebookId, index), embeds }, this.env),
      );
    });
  }

  /** A new empty page at `at` (default: the end); later pages move down. Returns the count. */
  async insert(notebookId: string, at?: number): Promise<number> {
    return this.table.db.transaction('rw', this.table, async () => {
      const pages = await this.forNotebook(notebookId);
      const where = Math.min(Math.max(at ?? pages.length, 0), pages.length);
      const byId = new Map(pages.map((p) => [p.id, p]));
      for (const move of shiftForInsert(reindexed(pages), where)) {
        const p = byId.get(move.id);
        if (p) await this.table.put(touch(p, { index: move.index }, this.env));
      }
      await this.table.add(newRecord<NotebookPage>(emptyPage(notebookId, where), this.env));
      return pages.length + 1;
    });
  }

  /** Tombstones the page at `index`; later pages move up. Returns the count left. */
  async remove(notebookId: string, index: number): Promise<number> {
    return this.table.db.transaction('rw', this.table, async () => {
      const pages = reindexed(await this.forNotebook(notebookId));
      const target = pages.find((p) => p.index === index);
      if (!target) return pages.length;
      await this.table.put(softDelete(target, this.env));
      const byId = new Map(pages.map((p) => [p.id, p]));
      for (const move of shiftAfterRemove(pages, index)) {
        const p = byId.get(move.id);
        if (p) await this.table.put(touch(p, { index: move.index }, this.env));
      }
      return pages.length - 1;
    });
  }
}

/** Pages with contiguous indexes (their order kept): repairs gaps before shifting. */
function reindexed(pages: readonly NotebookPage[]): NotebookPage[] {
  return pages.map((p, i) => (p.index === i ? p : { ...p, index: i }));
}

export class SettingsRepository extends Repository<SettingsRecord> {
  /** The stored values of one level, or undefined. `scopeId` is '' for global. */
  async getLevel(scope: SettingsRecord['scope'], scopeId = ''): Promise<unknown> {
    return live(await this.table.where('[scope+scopeId]').equals([scope, scopeId]).first())?.values;
  }

  async saveLevel(
    scope: SettingsRecord['scope'],
    scopeId: string,
    values: unknown,
  ): Promise<SettingsRecord> {
    return this.table.db.transaction('rw', this.table, async () => {
      const existing = await this.table.where('[scope+scopeId]').equals([scope, scopeId]).first();
      const next = existing
        ? revive(existing, { values }, this.env)
        : newRecord<SettingsRecord>({ scope, scopeId, values }, this.env);
      await this.table.put(next);
      return next;
    });
  }
}

/** Everything reader-ui needs from storage, over one database. */
export interface Repositories {
  db: ReaderDB;
  books: BooksRepository;
  equationIndex: EquationIndexRepository;
  equationOverrides: EquationOverridesRepository;
  equationNotes: EquationNotesRepository;
  pageInk: PageInkRepository;
  markers: MarkersRepository;
  returnPoints: ReturnPointsRepository;
  workspaces: WorkspacesRepository;
  settings: SettingsRepository;
  folders: FoldersRepository;
  folderItems: FolderItemsRepository;
  notebooks: NotebooksRepository;
  notebookPages: NotebookPagesRepository;
  storedFiles: StoredFilesRepository;
}

export function createRepositories(db: ReaderDB, env: RecordEnv = defaultEnv): Repositories {
  return {
    db,
    books: new BooksRepository(db.books, env),
    equationIndex: new EquationIndexRepository(db.equationIndex, env),
    equationOverrides: new EquationOverridesRepository(db.equationOverrides, env),
    equationNotes: new EquationNotesRepository(db.equationNotes, env),
    pageInk: new PageInkRepository(db.pageInk, env),
    markers: new MarkersRepository(db.markers, env),
    returnPoints: new ReturnPointsRepository(db.returnPoints, env),
    workspaces: new WorkspacesRepository(db.workspaces, env),
    settings: new SettingsRepository(db.settings, env),
    folders: new FoldersRepository(db.folders, db.folderItems, env),
    folderItems: new FolderItemsRepository(db.folderItems, env),
    notebooks: new NotebooksRepository(db.notebooks, db.notebookPages, db.folderItems, env),
    notebookPages: new NotebookPagesRepository(db.notebookPages, env),
    storedFiles: new StoredFilesRepository(db.storedFiles, env),
  };
}
