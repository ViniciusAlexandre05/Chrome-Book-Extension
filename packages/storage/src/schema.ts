import { Dexie, type Table, type Transaction } from 'dexie';
import type {
  Book,
  EquationIndex,
  EquationNote,
  EquationOverride,
  Folder,
  FolderItem,
  Marker,
  Notebook,
  NotebookPage,
  PageInk,
  ReturnPoint,
  SettingsRecord,
  StoredFile,
  ForeignRecord,
  Workspace,
} from '@reader/core';

export const DB_NAME = 'reader';

/**
 * Every schema version, oldest first. RELEASED VERSIONS ARE FROZEN (CLAUDE.md): a change means
 * appending a new version with only the changed stores plus an `upgrade`, and a migration test
 * in migrations.test.ts that opens data written at the previous version.
 *
 * Booleans can't be indexed in IndexedDB, so tombstones are filtered in memory: per-book queries
 * are small, and the book list is bounded by what one person reads.
 */
export interface SchemaVersion {
  version: number;
  stores: Record<string, string | null>;
  upgrade?: (tx: Transaction) => Promise<void> | void;
}

export const SCHEMA: readonly SchemaVersion[] = [
  {
    version: 1,
    stores: {
      books: 'id, fingerprint, sha256, lastOpenedAt, *folderIds',
      equationIndex: 'id, &bookId',
      equationOverrides: 'id, bookId, [bookId+label]',
      equationNotes: 'id, bookId, [bookId+label], updatedAt',
      pageInk: 'id, bookId, &[bookId+page]',
      markers: 'id, bookId',
      returnPoints: 'id, &bookId',
      workspaces: 'id, &bookId',
      settings: 'id, &[scope+scopeId]',
    },
  },
  {
    // v2 study folders (§9, T2.4.1): new tables only, so v1 rows need no upgrade. Compound keys
    // aren't unique: tombstoned rows keep their keys, and repositories upsert in a transaction.
    version: 2,
    stores: {
      folders: 'id, order',
      folderItems: 'id, folderId, refId, [folderId+refId]',
      notebooks: 'id, folderId',
      notebookPages: 'id, notebookId, [notebookId+index]',
      storedFiles: 'id, &hash',
    },
  },
  {
    // Transfer bundles (T2.6.1b): rows of tables a newer app has, kept as they came. New table
    // only, so older rows need no upgrade.
    version: 3,
    stores: {
      foreignRecords: 'id, table',
    },
  },
];

export const CURRENT_VERSION = SCHEMA[SCHEMA.length - 1]?.version ?? 0;

export class ReaderDB extends Dexie {
  books!: Table<Book, string>;
  equationIndex!: Table<EquationIndex, string>;
  equationOverrides!: Table<EquationOverride, string>;
  equationNotes!: Table<EquationNote, string>;
  pageInk!: Table<PageInk, string>;
  markers!: Table<Marker, string>;
  returnPoints!: Table<ReturnPoint, string>;
  workspaces!: Table<Workspace, string>;
  settings!: Table<SettingsRecord, string>;
  folders!: Table<Folder, string>;
  folderItems!: Table<FolderItem, string>;
  notebooks!: Table<Notebook, string>;
  notebookPages!: Table<NotebookPage, string>;
  storedFiles!: Table<StoredFile, string>;
  foreignRecords!: Table<ForeignRecord, string>;

  /**
   * @param upToVersion only for migration tests: declare the schema as an older release did,
   *   to write data in that version's shape before reopening at the current one.
   */
  constructor(name = DB_NAME, { upToVersion = CURRENT_VERSION }: { upToVersion?: number } = {}) {
    super(name);
    for (const v of SCHEMA) {
      if (v.version > upToVersion) break;
      const declared = this.version(v.version).stores(v.stores);
      if (v.upgrade) declared.upgrade(v.upgrade);
    }
  }
}
