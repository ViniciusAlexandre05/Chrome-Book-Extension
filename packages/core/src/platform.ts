/**
 * The Platform interface (PLAN.md §2): the only way reader-ui reaches files, the screen and the
 * host. Each host implements it — the Chrome extension and the web harness now, Android in v2.
 *
 * Pure types and helpers only: no DOM types, so nothing here depends on a browser.
 */

import type { ChangeLists, ChangelogEntry } from './updates/changelog.ts';

export type PlatformKind = 'chrome-ext' | 'web' | 'android';
export type DeviceClass = 'desktop' | 'tablet';

/** Where an opened file came from. Local files have no URL we could reopen. */
export type FileOrigin =
  { readonly kind: 'local' } | { readonly kind: 'url'; readonly url: string };

/** A file the platform has opened. Bytes are read through `Platform.readRange`. */
export interface OpenedFile {
  /** Opaque per-session id; meaningless after `closeFile` or a reload. */
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly mimeType: string;
  readonly origin: FileOrigin;
  readonly lastModified?: number;
}

/** Structural subset of a DOM `File`, so a dropped file can be passed in without DOM types. */
export interface FileLike {
  readonly name: string;
  readonly size: number;
  readonly type: string;
  readonly lastModified?: number;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

/** A file from drag-and-drop. `handle` is a platform file handle when the host provides one. */
export interface DroppedFile {
  readonly file: FileLike;
  readonly handle?: unknown;
}

export interface OpenFileOptions {
  readonly description?: string;
  readonly mimeTypes?: readonly string[];
  readonly extensions?: readonly string[];
}

/**
 * Where a picked book is kept when it's added to a folder (T2.4.3b, user decision 2026-11-27):
 * where it is (read in place), a copy in the app's storage, or moved into a visible device
 * folder (the original deleted after the copy is verified).
 */
export type KeepMode = 'place' | 'copy' | 'move';

export interface KeptFile {
  readonly file: OpenedFile;
  /** Move only: false when the original couldn't be deleted (both copies are kept). */
  readonly originalDeleted: boolean;
  /** Move only: the visible folder it went to, e.g. "Documents/Reader/Robotics". */
  readonly location?: string;
}

/** A file copied into the app's own storage (images and other folder files, T2.4.3c). */
export interface StoredBytes {
  /** The platform's key for the copy (`StoredFile.storageKey`). */
  readonly storageKey: string;
  /** SHA-256 of the bytes, hex: the same content is stored once. */
  readonly hash: string;
}

/** What the platform needs to know about a stored file to reopen or hand it to another app. */
export interface StoredFileInfo {
  readonly name: string;
  readonly mimeType: string;
}

/** Handing a stored file to another app: `no-app` when nothing installed can open its type. */
export type ViewResult = 'opened' | 'no-app';

export const PDF_FILE_OPTIONS: OpenFileOptions = {
  description: 'PDF documents',
  mimeTypes: ['application/pdf'],
  extensions: ['.pdf'],
};

export type RestoreResult =
  | { readonly status: 'ok'; readonly file: OpenedFile }
  /** The handle exists but read permission must be granted by a user gesture. */
  | { readonly status: 'needs-permission' }
  /** The handle is unknown, or its file was moved or deleted. */
  | { readonly status: 'missing' };

export interface SaveFileRequest {
  readonly suggestedName: string;
  readonly mimeType: string;
  readonly data: Uint8Array<ArrayBuffer>;
}

export type SaveResult = 'saved' | 'cancelled';
/** `saved` means sharing wasn't available and the file was saved instead. */
export type ShareResult = 'shared' | 'saved' | 'cancelled';

/** Rotation lock: `auto` follows the device (and the system rotation setting). */
export type OrientationLock = 'auto' | 'portrait' | 'landscape';

export interface WakeLockHandle {
  /** False when the platform can't keep the screen on, or the lock was lost and not regained. */
  readonly active: boolean;
  release(): Promise<void>;
}

/**
 * Whether the host may read a URL, and if not, what the user can do about it:
 * - `needs-file-access`: a `file://` URL, and the user must allow file access (extension setting)
 * - `needs-site-permission`: the site blocks cross-origin reads; `requestUrlAccess` can ask
 */
export type UrlAccess = 'ok' | 'needs-file-access' | 'needs-site-permission' | 'unknown';

/** A release offered by the in-app updater (T2.7.1). Notes are plain text. */
export interface AppRelease {
  readonly tag: string;
  readonly versionName: string;
  readonly versionCode: number;
  readonly date: string | null;
  readonly notes: string;
  /** Download size in bytes. */
  readonly size: number;
  /** A GitHub pre-release ("test version"). */
  readonly prerelease: boolean;
  /** Its update log (T2.7.2); null for releases made before it (then `notes`). */
  readonly changes: ChangeLists | null;
}

export type ReleaseRelation = 'newer' | 'installed' | 'older';

export interface AppReleaseChoice extends AppRelease {
  readonly relation: ReleaseRelation;
}

/** What the updater is doing; the host pushes a new one on every change. */
export interface AppUpdateState {
  readonly versionName: string;
  readonly versionCode: number;
  readonly checking: boolean;
  /** "Up to date · checked 14:05". */
  readonly status: string | null;
  readonly available: AppRelease | null;
  readonly loadingVersions: boolean;
  readonly versions: readonly AppReleaseChoice[] | null;
  readonly download: { readonly tag: string; readonly done: number; readonly total: number } | null;
  /** Android's install prompt is up. */
  readonly installing: boolean;
  readonly error: string | null;
  readonly info: string | null;
  /** Once, after an in-app update: the new version and what's new. */
  readonly updatedTo: {
    readonly version: string;
    readonly notes: string;
    /** The version updated from, when known: the log shows every version in between. */
    readonly from: string | null;
  } | null;
}

/**
 * In-app updates from GitHub Releases (T2.7.1): online only when the user asks. Every action
 * returns at once; progress and results arrive through `subscribe`.
 */
export interface AppUpdates {
  state(): Promise<AppUpdateState>;
  /** Calls `listener` on every change. Returns an unsubscribe function. */
  subscribe(listener: (state: AppUpdateState) => void): () => void;
  check(includeTest: boolean): Promise<void>;
  loadVersions(includeTest: boolean): Promise<void>;
  /** The test-version switch changed: forget earlier results. */
  clearResults(): Promise<void>;
  /** Newer: download, verify and install. Older: download and save to Downloads. */
  install(tag: string): Promise<void>;
  cancel(): Promise<void>;
  dismissUpdated(): Promise<void>;
  /** The update log bundled with this app version (T2.7.2): works offline. */
  log(): Promise<readonly ChangelogEntry[]>;
}

export interface Platform {
  readonly kind: PlatformKind;

  /** In-app updates (Android, T2.7.1). Hosts that update another way leave this out. */
  readonly updates?: AppUpdates;

  getDeviceClass(): DeviceClass;

  /** Show the host's file picker. Resolves `null` if the user cancels. */
  openFile(options?: OpenFileOptions): Promise<OpenedFile | null>;
  /**
   * The picker with several files allowed (adding to a folder, T2.4.3). Resolves `[]` on cancel.
   * Optional: hosts without it fall back to `openFile`.
   */
  openFiles?(options?: OpenFileOptions): Promise<OpenedFile[]>;
  /** The keep modes this host offers besides 'place' (absent: only 'place'). */
  keepModes?(): Promise<KeepMode[]>;
  /**
   * Copies or moves a picked file (T2.4.3b). The result reads from the new place; the given
   * file is closed. Move deletes the original only after checking the copy.
   */
  keepFile?(file: OpenedFile, mode: 'copy' | 'move', folderName: string): Promise<KeptFile>;
  /**
   * Copies a picked file into the app's own storage (T2.4.3c), deduplicated by content. The
   * given file stays open (the caller closes it). Hosts without app storage leave this out.
   */
  storeFile?(file: OpenedFile): Promise<StoredBytes>;
  /** Opens a stored copy for reading; `null` when it is gone. */
  openStored?(storageKey: string, info: StoredFileInfo): Promise<OpenedFile | null>;
  /**
   * Hands a stored file to another app (Android: the "Open with" chooser). Hosts without this
   * leave it out; the UI saves the file instead.
   */
  viewExternally?(storageKey: string, info: StoredFileInfo): Promise<ViewResult>;
  /** Open a remote (or `file://`) URL; bytes are fetched lazily by range where supported. */
  openUrl(url: string): Promise<OpenedFile>;
  /** After `openUrl` failed: why, as far as the host can tell. */
  urlAccess(url: string): Promise<UrlAccess>;
  /** Ask (from a user gesture) for permission to read `url`'s site. True if granted. */
  requestUrlAccess(url: string): Promise<boolean>;
  /** Show the host's settings where the user can allow access to local files, if any. */
  openFileAccessSettings(): Promise<void>;
  /** Adopt a file the UI received by drag-and-drop. */
  adoptFile(dropped: DroppedFile): Promise<OpenedFile>;
  /** Read bytes `[start, end)`. Never loads the whole file unless the source can't do ranges. */
  readRange(file: OpenedFile, start: number, end: number): Promise<Uint8Array>;
  /** Release the platform's reference to an opened file. */
  closeFile(file: OpenedFile): void;

  /** Store a reopenable handle. Returns its key, or `null` if this file can't be reopened later. */
  persistHandle(file: OpenedFile): Promise<string | null>;
  /**
   * Reopen a persisted handle. With `requestPermission: true` the host may prompt the user,
   * so call it only from a user gesture.
   */
  restoreHandle(key: string, options: { requestPermission: boolean }): Promise<RestoreResult>;
  forgetHandle(key: string): Promise<void>;

  saveFile(request: SaveFileRequest): Promise<SaveResult>;
  shareFile(request: SaveFileRequest): Promise<ShareResult>;
  /** Puts text on the system clipboard (copy text, T2.8.5). Absent: the host can't. */
  copyText?(text: string): Promise<void>;
  /**
   * Puts a PNG on the clipboard (snip, T2.8.6). Hosts that can't copy images leave it out; it
   * may still reject where the clipboard refuses images (some WebViews).
   */
  copyImage?(png: Uint8Array<ArrayBuffer>): Promise<void>;

  /** Keep the screen on until released. The host re-acquires it when the page becomes visible. */
  keepAwake(): Promise<WakeLockHandle>;

  /**
   * Lock the screen rotation (T2.2.4). Hosts that can't (browsers outside fullscreen) leave this
   * out, and the UI hides the setting.
   */
  setOrientation?(lock: OrientationLock): Promise<void>;

  /**
   * A file the host hands to the app to read (Android "Open with", v2): the listener gets it,
   * already open. Hosts without such a path leave this out.
   */
  onIncomingFile?(listener: (file: OpenedFile) => void): () => void;
  /**
   * Files another app shares (Android "Share → Add to folder…", T2.4.4), already open; `failed`
   * counts the ones that couldn't be read. Access may last only while the app runs, so they are
   * copied when kept. Hosts without sharing leave this out.
   */
  onIncomingShare?(listener: (share: IncomingShare) => void): () => void;
}

/** Files shared from another app (T2.4.4). */
export interface IncomingShare {
  readonly files: readonly OpenedFile[];
  readonly failed: number;
}

export type PlatformErrorCode = 'range' | 'closed' | 'io' | 'permission-denied' | 'unsupported';

export class PlatformError extends Error {
  override readonly name = 'PlatformError';
  readonly code: PlatformErrorCode;

  constructor(code: PlatformErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
  }
}

/** Validate a byte range `[start, end)` against a file size. Throws `PlatformError('range')`. */
export function checkRange(start: number, end: number, size: number): void {
  const ok =
    Number.isSafeInteger(start) &&
    Number.isSafeInteger(end) &&
    start >= 0 &&
    start <= end &&
    end <= size;
  if (!ok) {
    throw new PlatformError('range', `Invalid byte range [${start}, ${end}) for size ${size}`);
  }
}

export interface DeviceSignals {
  /** `matchMedia('(pointer: coarse)')` — the *primary* pointer. */
  readonly primaryPointerCoarse: boolean;
  readonly maxTouchPoints: number;
  readonly screenShortSideCssPx: number;
}

/**
 * A touch laptop has a fine primary pointer (mouse/trackpad) and stays `desktop`; a tablet's
 * primary pointer is the finger. Screen size isn't decisive yet but is kept for later tuning.
 */
export function classifyDevice(signals: DeviceSignals): DeviceClass {
  return signals.primaryPointerCoarse && signals.maxTouchPoints > 0 ? 'tablet' : 'desktop';
}

export function guessMimeType(name: string, reported: string): string {
  if (reported) return reported;
  if (/\.pdf$/i.test(name)) return 'application/pdf';
  return 'application/octet-stream';
}
