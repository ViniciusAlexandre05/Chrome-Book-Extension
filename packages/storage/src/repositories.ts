import type { IndexableType, Table } from 'dexie';
import type {
  BaseRecord,
  Book,
  EquationIndex,
  EquationNote,
  EquationOverride,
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
  };
}
