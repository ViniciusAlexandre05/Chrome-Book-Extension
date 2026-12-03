/**
 * The `.bookdata` transfer bundle (§8, T1.7.5 / T2.6.1): every record worth moving between
 * devices, as JSON (the app gzips it). Binary fields (ink) are `{ "$bytes": base64 }`. Pure: no
 * DOM, no compression here.
 */

export const BUNDLE_FORMAT = 'reader.bookdata';
/** Bumped when the shape changes. Import accepts every older version, and newer ones too. */
export const BUNDLE_FORMAT_VERSION = 1;

/**
 * Tables a bundle carries, in the order they're merged. Not carried (§7): the equation index
 * (rebuilt on open), Return points and workspaces (this device's place and layout).
 */
export const BUNDLE_TABLES = [
  'books',
  'storedFiles',
  'equationOverrides',
  'equationNotes',
  'pageInk',
  'markers',
  'settings',
  'folders',
  'folderItems',
  'notebooks',
  'notebookPages',
] as const;
export type BundleTable = (typeof BUNDLE_TABLES)[number];

export type BundleTables = Partial<Record<BundleTable, unknown[]>>;

/** A stored file's bytes (images and other files of folders; PDFs aren't carried). */
export interface BundleFile {
  /** `StoredFile.id` in the bundle's own ids. */
  id: string;
  bytes: Uint8Array;
}

export interface Bundle {
  formatVersion: number;
  createdAt: number;
  tables: BundleTables;
  /** Tables this version doesn't know (from a newer app): kept as they are, never dropped. */
  unknownTables: Record<string, unknown[]>;
  files: BundleFile[];
}

export class BundleError extends Error {}

/** The bundle as JSON text (binary fields as base64). */
export function encodeBundle(bundle: Bundle): string {
  const tables: Record<string, unknown[]> = { ...bundle.unknownTables };
  for (const t of BUNDLE_TABLES) {
    const rows = bundle.tables[t];
    if (rows) tables[t] = rows;
  }
  return JSON.stringify(
    {
      format: BUNDLE_FORMAT,
      formatVersion: bundle.formatVersion,
      createdAt: bundle.createdAt,
      tables,
      files: bundle.files,
    },
    (_key, value: unknown) =>
      value instanceof Uint8Array ? { $bytes: toBase64(value) } : (value as unknown),
  );
}

/** Reads bundle JSON. Throws `BundleError` when it isn't a bundle. */
export function decodeBundle(text: string): Bundle {
  let raw: unknown;
  try {
    raw = JSON.parse(text, (_key, value: unknown) => {
      if (
        value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.keys(value).length === 1 &&
        typeof (value as { $bytes?: unknown }).$bytes === 'string'
      ) {
        return fromBase64((value as { $bytes: string }).$bytes);
      }
      return value;
    });
  } catch {
    throw new BundleError('not JSON');
  }
  if (!isObject(raw) || raw.format !== BUNDLE_FORMAT) throw new BundleError('not a bundle');
  const formatVersion = raw.formatVersion;
  if (typeof formatVersion !== 'number' || !Number.isInteger(formatVersion) || formatVersion < 1)
    throw new BundleError('bad format version');
  if (!isObject(raw.tables)) throw new BundleError('no tables');
  const known = new Set<string>(BUNDLE_TABLES);
  const tables: BundleTables = {};
  const unknownTables: Record<string, unknown[]> = {};
  for (const [name, rows] of Object.entries(raw.tables)) {
    if (!Array.isArray(rows)) continue;
    if (known.has(name)) tables[name as BundleTable] = rows as unknown[];
    else unknownTables[name] = rows as unknown[];
  }
  const files: BundleFile[] = [];
  if (Array.isArray(raw.files)) {
    for (const f of raw.files as unknown[]) {
      if (isObject(f) && typeof f.id === 'string' && f.bytes instanceof Uint8Array)
        files.push({ id: f.id, bytes: f.bytes });
    }
  }
  const createdAt = typeof raw.createdAt === 'number' ? raw.createdAt : 0;
  return { formatVersion, createdAt, tables, unknownTables, files };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// ---- base64 (core has no btoa/atob: they're browser globals) ----

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = new Map<string, number>([...ALPHABET].map((c, i) => [c, i]));

const ch = (n: number): string => ALPHABET.charAt(n & 63);

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += ch(n >> 18) + ch(n >> 12) + ch(n >> 6) + ch(n);
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = (bytes[i] ?? 0) << 16;
    out += ch(n >> 18) + ch(n >> 12) + '==';
  } else if (rest === 2) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8);
    out += ch(n >> 18) + ch(n >> 12) + ch(n >> 6) + '=';
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const v = [0, 1, 2, 3].map((k) => {
      const c = clean[i + k];
      if (c === undefined) return 0;
      const n = LOOKUP.get(c);
      if (n === undefined) throw new BundleError('bad base64');
      return n;
    });
    const n = ((v[0] ?? 0) << 18) | ((v[1] ?? 0) << 12) | ((v[2] ?? 0) << 6) | (v[3] ?? 0);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}
