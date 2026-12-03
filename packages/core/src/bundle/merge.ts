import type {
  BaseRecord,
  Book,
  FolderItem,
  NotebookPage,
  SettingsRecord,
  StoredFile,
} from '../model/records.ts';
import { BUNDLE_TABLES, type BundleTable, type BundleTables } from './format.ts';

/**
 * Merging a bundle into this device's data (§8, T1.7.5 / T2.6.1): the newest version of each
 * record wins (`updatedAt`), tombstones included, so a deletion travels like an edit.
 *
 * Each device gives the same book its own id, so incoming books are matched to local ones by
 * content (`sha256`, else the PDF fingerprint) and stored files by hash, and every reference to
 * them is rewritten to the local id. Records that are one-per-thing (a page's ink, a label's
 * note, a level's settings…) are matched by that key too, so two devices' copies don't end up
 * side by side. Pure: in come the local rows, out come the rows to write.
 */

export interface MergeResult {
  /** Rows to put, per table (in local ids). */
  writes: Partial<Record<BundleTable, BaseRecord[]>>;
  /** Incoming id → local id, for books and stored files that matched local ones. */
  idMap: Map<string, string>;
  /** Rows skipped because they weren't records (bad id or dates). */
  skipped: number;
}

/** One-per-thing keys: an incoming row with the same key as a local one is that row. */
const NATURAL_KEYS: Partial<Record<BundleTable, (r: Record<string, unknown>) => string | null>> = {
  pageInk: (r) => key(r.bookId, r.page),
  equationNotes: (r) => key(r.bookId, r.label),
  equationOverrides: (r) => key(r.bookId, r.label, r.page),
  settings: (r) => key(r.scope, r.scopeId),
  folderItems: (r) => key(r.folderId, r.refId),
};

/** Book fields that belong to this device: never taken from another one. */
const LOCAL_BOOK_FIELDS = ['handleKey', 'lastPosition', 'lastOpenedAt', 'thumbnail'] as const;

export function mergeBundle(local: BundleTables, incoming: BundleTables): MergeResult {
  const writes: Partial<Record<BundleTable, BaseRecord[]>> = {};
  const idMap = new Map<string, string>();
  let skipped = 0;
  const put = (table: BundleTable, row: BaseRecord) => (writes[table] ??= []).push(row);

  // Books and stored files first: everything else refers to them.
  const localBooks = records(local.books) as unknown as Book[];
  for (const raw of incoming.books ?? []) {
    if (!isRecord(raw)) {
      skipped++;
      continue;
    }
    const b = raw as unknown as Book;
    const same = localBooks.find((l) => sameBook(l, b));
    if (same) {
      idMap.set(b.id, same.id);
      if (b.updatedAt > same.updatedAt) put('books', mergedBook(same, b));
    } else {
      const fresh: Record<string, unknown> = { ...raw, handleKey: null };
      delete fresh.thumbnail; // a picture of the PDF, made again on this device
      put('books', fresh as unknown as BaseRecord);
    }
  }
  const localFiles = records(local.storedFiles) as unknown as StoredFile[];
  for (const raw of incoming.storedFiles ?? []) {
    if (!isRecord(raw)) {
      skipped++;
      continue;
    }
    const f = raw as unknown as StoredFile;
    const same = localFiles.find((l) => l.hash === f.hash);
    if (same) idMap.set(f.id, same.id);
    else put('storedFiles', raw);
  }

  const mapped = (id: unknown): unknown => (typeof id === 'string' ? (idMap.get(id) ?? id) : id);

  for (const table of BUNDLE_TABLES) {
    if (table === 'books' || table === 'storedFiles') continue;
    const naturalKey = NATURAL_KEYS[table];
    const mine = records(local[table]);
    const byId = new Map(mine.map((r) => [r.id, r]));
    const byKey = new Map<string, BaseRecord>();
    if (naturalKey) {
      for (const r of mine) {
        const k = naturalKey(r as unknown as Record<string, unknown>);
        // A live row wins the key over a tombstone with the same key.
        if (k !== null && !(byKey.get(k)?.deleted === false && r.deleted)) byKey.set(k, r);
      }
    }
    for (const raw of incoming[table] ?? []) {
      if (!isRecord(raw)) {
        skipped++;
        continue;
      }
      const row = remap(table, raw, mapped);
      const k = naturalKey?.(row as unknown as Record<string, unknown>) ?? null;
      const existing = byId.get(row.id) ?? (k !== null ? byKey.get(k) : undefined);
      if (existing && row.updatedAt <= existing.updatedAt) continue; // ours is as new or newer
      // Same thing under another id: it keeps our id (unique indexes, references to it).
      const out = existing ? { ...row, id: existing.id, createdAt: existing.createdAt } : row;
      put(table, out);
      byId.set(out.id, out);
      if (k !== null) byKey.set(k, out);
    }
  }
  return { writes, idMap, skipped };
}

/** References to books and stored files, rewritten to local ids. */
function remap(table: BundleTable, row: BaseRecord, mapped: (id: unknown) => unknown): BaseRecord {
  const r = row as unknown as Record<string, unknown>;
  switch (table) {
    case 'equationOverrides':
    case 'equationNotes':
    case 'pageInk': // book pages, and folder images' ink (keyed by the stored file's id)
    case 'markers':
      return { ...r, bookId: mapped(r.bookId) } as unknown as BaseRecord;
    case 'settings': {
      const s = row as SettingsRecord;
      const out: SettingsRecord =
        s.scope === 'book' ? { ...s, scopeId: String(mapped(s.scopeId)) } : s;
      return out;
    }
    case 'folderItems': {
      const i = row as FolderItem;
      const out: FolderItem = i.kind === 'notebook' ? i : { ...i, refId: String(mapped(i.refId)) };
      return out;
    }
    case 'notebookPages': {
      const p = row as NotebookPage;
      if (!Array.isArray(p.embeds)) return p;
      const out: NotebookPage = {
        ...p,
        embeds: p.embeds.map((e) => ({ ...e, bookId: String(mapped(e.bookId)) })),
      };
      return out;
    }
    default:
      return row;
  }
}

function sameBook(a: Book, b: Book): boolean {
  if (a.sha256 && b.sha256) return a.sha256 === b.sha256;
  return a.fingerprint !== '' && a.fingerprint === b.fingerprint;
}

/** The newer book record, keeping this device's own fields (file handle, place, thumbnail). */
function mergedBook(local: Book, incoming: Book): BaseRecord {
  const out: Record<string, unknown> = { id: local.id, createdAt: local.createdAt };
  for (const [k, v] of Object.entries(incoming)) {
    if (k === 'id' || k === 'createdAt' || (LOCAL_BOOK_FIELDS as readonly string[]).includes(k))
      continue;
    out[k] = v;
  }
  for (const f of LOCAL_BOOK_FIELDS) if (f in local) out[f] = local[f];
  return out as unknown as BaseRecord;
}

function records(rows: unknown[] | undefined): BaseRecord[] {
  return (rows ?? []).filter(isRecord);
}

function isRecord(v: unknown): v is BaseRecord {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id !== '' &&
    typeof r.updatedAt === 'number' &&
    Number.isFinite(r.updatedAt) &&
    typeof r.createdAt === 'number' &&
    typeof r.deleted === 'boolean'
  );
}

function key(...parts: unknown[]): string | null {
  if (parts.some((p) => typeof p !== 'string' && typeof p !== 'number')) return null;
  return JSON.stringify(parts);
}
