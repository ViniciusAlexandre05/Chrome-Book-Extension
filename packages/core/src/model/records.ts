/**
 * Stored records (PLAN.md §7). Types only: storage persists them, the bundle format (T1.7.5)
 * merges them. Geometry is in PDF points, top-left origin; pages are 0-based.
 */

/** Every record: what makes last-write-wins merging and tombstones possible (CLAUDE.md §Data). */
export interface BaseRecord {
  /** UUID. */
  id: string;
  /** ms since epoch. */
  createdAt: number;
  updatedAt: number;
  /** Tombstone. Deleting sets this; only an explicit purge removes the row. */
  deleted: boolean;
}

/**
 * Binary data stored in IndexedDB (a DOM `Blob` in the app). Structural, because core has no DOM
 * types; a `Blob` satisfies it.
 */
export interface StoredBlob {
  readonly size: number;
  readonly type: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** `[x0, y0, x1, y1]` in PDF points, top-left origin. */
export type Rect = [x0: number, y0: number, x1: number, y1: number];

/** Page size in PDF points, `[width, height]`. */
export type PageSize = [width: number, height: number];

/**
 * A book the user has opened. Identity (§3.1): `fingerprint` (PDF.js `fingerprints[0]`) is known
 * at once; `sha256` of the file bytes arrives from a background worker. `id` is a UUID so a
 * book keeps its notes even if one of those turns out to differ on another device.
 */
export interface Book extends BaseRecord {
  title: string;
  fileName: string;
  fileSize: number;
  fingerprint: string;
  sha256: string | null;
  pageCount: number;
  pageSizes: PageSize[];
  lastOpenedAt: number;
  /** Equation indexer version that produced the stored index; 0 = not indexed. */
  indexVersion: number;
  /** v2 study folders; present from v1 so no migration is needed later (§2). */
  folderIds: string[];
  /** Key of the persisted file handle in the platform's handle store, if any (T1.0.3). */
  handleKey: string | null;
  /** Where the book was left, restored on open (T1.1.5). */
  lastPosition: ViewPosition | null;
  /**
   * Trim margins (T1.1.7): measured ink box per page index, `[x0, y0, x1, y1]` fractions, null for
   * blank pages. Optional: absent on records written before T1.1.7 (not indexed, no migration).
   */
  contentBoxes?: Record<number, readonly [number, number, number, number] | null>;
  /** Library thumbnail (T1.1.8b): first page, small WebP, original colors. Optional, not indexed. */
  thumbnail?: StoredBlob;
}

export interface ViewPosition {
  page: number;
  /** Offset into the page, as a fraction of its height (zoom-independent). */
  pageOffset: number;
  zoom: number;
}

export interface EquationEntry {
  label: string;
  page: number;
  bbox: Rect;
  confidence: number;
}

/** Regenerable cache, never transferred (§7). One per book. */
export interface EquationIndex extends BaseRecord {
  bookId: string;
  indexVersion: number;
  entries: EquationEntry[];
  /** Learned label style (side, pattern); shape owned by the indexer. */
  style: unknown;
  /** Pages indexed so far: the indexer is progressive (§3.5). */
  indexedPages: number[];
  /**
   * References found in the text (§3.3), for link hotspots. Optional: absent on records written
   * before T1.2.5 (not indexed, no migration).
   */
  references?: IndexedReference[];
}

/** A reference in the text: its labels and one clickable span per label. */
export interface IndexedReference {
  page: number;
  labels: string[];
  spans: { label: string; rect: Rect }[];
}

/** User fix of a crop, or a manually added equation (§3.4). Wins over the index. */
export interface EquationOverride extends BaseRecord {
  bookId: string;
  label: string;
  page: number;
  bbox: Rect;
}

export interface EquationNote extends BaseRecord {
  bookId: string;
  label: string;
  text: string;
  /** v2: handwritten note, encoded strokes (§5.1). */
  ink: Uint8Array | null;
}

/** All ink of one page, binary-encoded (§5.1). One record per (book, page). */
export interface PageInk extends BaseRecord {
  bookId: string;
  page: number;
  strokes: Uint8Array;
}

export interface Marker extends BaseRecord {
  bookId: string;
  name: string;
  /** Theme marker slot 0–5, never a color (§10.1). */
  colorSlot: number;
  /** Slot of the chip's dot, when it differs from `colorSlot`. Absent in older records. */
  dotSlot?: number;
  order: number;
  page: number;
  pageOffset: number;
  zoom: number;
}

/** Where ↩ Return goes. Local only, not transferred (§7). One per book. */
export interface ReturnPoint extends BaseRecord {
  bookId: string;
  page: number;
  pageOffset: number;
  zoom: number;
}

export type PaneLayout = '1' | '2h' | '2v' | '4';

export interface PaneState {
  /** v1 only has `pdf`; v2 adds notebook, image, annotations (§2). */
  kind: 'pdf';
  position: ViewPosition;
}

export interface EquationWindowState {
  label: string;
  /**
   * Page of the definition shown (labels can repeat, §3.4). Optional: absent in workspaces saved
   * before T1.3.2 (then resolved by label).
   */
  page?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
}

export interface Workspace extends BaseRecord {
  bookId: string;
  layout: PaneLayout;
  panes: PaneState[];
  focusedPane: number;
  openEquationWindows: EquationWindowState[];
  /** Divider positions, fractions (T1.4.4). Optional: added after the first release. */
  split?: { x: number; y: number };
}

/** One settings level (§10.3). `scopeId` is '' for global, else the folder or book id. */
export interface SettingsRecord extends BaseRecord {
  scope: 'global' | 'folder' | 'book';
  scopeId: string;
  /** A `SettingsPatch`, stored as written; validated when resolved. */
  values: unknown;
}

// ---- v2: study folders (§9, T2.4.1) ----

/** A study subject ("Robotics"): books, notebooks, images and other files in one place (§9). */
export interface Folder extends BaseRecord {
  name: string;
  /** Marker palette slot (0–5) for the card's color: themes resolve it (§10.1, no stored colors). */
  colorSlot: number;
  /** Card order on the folder home. */
  order: number;
  lastOpenedAt: number;
  /** The folder's last split layout and open items (§9.3, written from 2.5). Opaque here. */
  lastLayout?: unknown;
}

export type FolderItemKind = 'book' | 'notebook' | 'image' | 'file';

/**
 * Membership of one thing in one folder: the only source of truth for what a folder holds and
 * in which order (`Book.folderIds` stays unused). A book in two folders is two items, one book.
 */
export interface FolderItem extends BaseRecord {
  folderId: string;
  kind: FolderItemKind;
  /** `Book.id`, `Notebook.id` or `StoredFile.id`, by `kind`. */
  refId: string;
  order: number;
}

/** Your own notes in a folder (§9.3, 2.5). */
export interface Notebook extends BaseRecord {
  folderId: string;
  title: string;
  template: 'blank' | 'lined' | 'grid';
  pageSize: PageSize;
  /** Where the notebook was left (T2.5.1). Optional: added after the v2 schema shipped. */
  lastPosition?: { page: number; pageOffset: number };
}

/** Typed text on a notebook page, in page points. */
export interface TextBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

/** A link back into a book on a notebook page (§9.3): rendered from the book when shown. */
export interface Embed {
  kind: 'equation' | 'snip';
  bookId: string;
  page: number;
  bbox: Rect;
  label?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NotebookPage extends BaseRecord {
  notebookId: string;
  /** Position in the notebook (0-based); not unique while pages are being reordered. */
  index: number;
  /** Encoded strokes (§5.1), as `PageInk`. */
  strokes: Uint8Array;
  textBoxes: TextBox[];
  embeds: Embed[];
}

/**
 * A record of a table this version doesn't know, from a newer app's bundle (§7 "keep unknown
 * record types", T2.6.1b): kept as it came, and exported again.
 */
export interface ForeignRecord extends BaseRecord {
  /** The bundle table it came in. */
  table: string;
  /** The row as it came. */
  row: unknown;
}

/** An image or other file kept by the app (books use `Book`), deduplicated by content hash. */
export interface StoredFile extends BaseRecord {
  /** SHA-256 of the bytes, hex. */
  hash: string;
  name: string;
  mime: string;
  size: number;
  /** Where the platform keeps the bytes (its own key; the bytes are not in IndexedDB). */
  storageKey: string;
}
