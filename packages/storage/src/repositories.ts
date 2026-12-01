import type { IndexableType, Table } from 'dexie';
import type {
  BaseRecord,
  Book,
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
  Workspace,
} from '@reader/core';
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
  notebooks: Repository<Notebook>;
  notebookPages: Repository<NotebookPage>;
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
    notebooks: new Repository(db.notebooks, env),
    notebookPages: new Repository(db.notebookPages, env),
    storedFiles: new StoredFilesRepository(db.storedFiles, env),
  };
}
