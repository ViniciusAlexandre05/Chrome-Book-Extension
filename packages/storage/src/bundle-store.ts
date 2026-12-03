import {
  BUNDLE_TABLES,
  mergeBundle,
  type BaseRecord,
  type BundleTable,
  type BundleTables,
  type ForeignRecord,
  type StoredFile,
} from '@reader/core';
import type { ReaderDB } from './schema.ts';
import { defaultEnv, type RecordEnv } from './records.ts';

/** What an export holds before the app adds files' bytes and compresses it (T2.6.1b). */
export interface ExportedTables {
  tables: BundleTables;
  unknownTables: Record<string, unknown[]>;
}

export interface ImportSummary {
  /** Rows written per table (new or newer than ours). */
  written: Partial<Record<BundleTable, number>>;
  /** Rows of tables this version doesn't know, kept as they came. */
  kept: number;
  /** Rows that weren't records. */
  skipped: number;
}

/**
 * Every bundle table, tombstones included (a deletion travels like an edit, §8), plus the rows
 * of unknown tables kept from earlier imports. Book thumbnails stay behind: they're pictures this
 * device makes again, and not JSON.
 */
export async function exportTables(db: ReaderDB): Promise<ExportedTables> {
  return db.transaction('r', [...BUNDLE_TABLES, 'foreignRecords'], async () => {
    const tables: BundleTables = {};
    for (const t of BUNDLE_TABLES) {
      const rows = (await db.table(t).toArray()) as Record<string, unknown>[];
      tables[t] =
        t === 'books'
          ? rows.map((r) =>
              Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'thumbnail')),
            )
          : rows;
    }
    const unknownTables: Record<string, unknown[]> = {};
    for (const f of await db.foreignRecords.toArray()) (unknownTables[f.table] ??= []).push(f.row);
    return { tables, unknownTables };
  });
}

/**
 * Incoming stored files that this device doesn't have yet (by hash): the app must store their
 * bytes, and give them this device's `storageKey`, before `importTables`.
 */
export async function newStoredFiles(db: ReaderDB, incoming: BundleTables): Promise<StoredFile[]> {
  const out: StoredFile[] = [];
  for (const row of (incoming.storedFiles ?? []) as StoredFile[]) {
    if (typeof row?.hash !== 'string') continue;
    if (!(await db.storedFiles.where('hash').equals(row.hash).first())) out.push(row);
  }
  return out;
}

/**
 * Merges a bundle into this device's data (core `mergeBundle`: newest record wins, books and
 * files matched by content) in one transaction: it all lands or none of it does.
 */
export async function importTables(
  db: ReaderDB,
  incoming: ExportedTables,
  env: RecordEnv = defaultEnv,
): Promise<ImportSummary> {
  return db.transaction('rw', [...BUNDLE_TABLES, 'foreignRecords'], async () => {
    const local: BundleTables = {};
    for (const t of BUNDLE_TABLES) local[t] = await db.table(t).toArray();
    const { writes, skipped } = mergeBundle(local, incoming.tables);
    const written: Partial<Record<BundleTable, number>> = {};
    for (const [t, rows] of Object.entries(writes) as [BundleTable, BaseRecord[]][]) {
      await db.table(t).bulkPut(rows);
      written[t] = rows.length;
    }
    let kept = 0;
    const now = env.now();
    for (const [table, rows] of Object.entries(incoming.unknownTables)) {
      for (const [i, row] of rows.entries()) {
        const rowId = isObject(row) && typeof row.id === 'string' ? row.id : `#${i}`;
        const id = `${table}/${rowId}`;
        const old = await db.foreignRecords.get(id);
        const time = (r: unknown) =>
          isObject(r) && typeof r.updatedAt === 'number' ? r.updatedAt : 0;
        if (old && time(old.row) > time(row)) continue; // ours is newer
        const rec: ForeignRecord = {
          id,
          table,
          row,
          createdAt: old?.createdAt ?? now,
          updatedAt: now,
          deleted: false,
        };
        await db.foreignRecords.put(rec);
        kept++;
      }
    }
    return { written, kept, skipped };
  });
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
