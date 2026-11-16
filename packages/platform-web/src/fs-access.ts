/**
 * Minimal File System Access API types (Chromium-only, not in TypeScript's DOM lib).
 * Only the members we use are declared.
 */

export type FsPermissionState = 'granted' | 'denied' | 'prompt';

export interface FsFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  queryPermission(descriptor: { mode: 'read' | 'readwrite' }): Promise<FsPermissionState>;
  requestPermission(descriptor: { mode: 'read' | 'readwrite' }): Promise<FsPermissionState>;
}

export interface FsWritable {
  write(data: BufferSource | Blob): Promise<void>;
  close(): Promise<void>;
}

export interface FsSaveHandle {
  createWritable(): Promise<FsWritable>;
}

export interface FsPickerType {
  description?: string;
  accept: Record<string, string[]>;
}

export type ShowOpenFilePicker = (options: {
  multiple?: boolean;
  excludeAcceptAllOption?: boolean;
  types?: FsPickerType[];
}) => Promise<FsFileHandle[]>;

export type ShowSaveFilePicker = (options: {
  suggestedName?: string;
  types?: FsPickerType[];
}) => Promise<FsSaveHandle>;

export function isFsFileHandle(value: unknown): value is FsFileHandle {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { kind?: unknown }).kind === 'file' &&
    typeof (value as { getFile?: unknown }).getFile === 'function'
  );
}

/** Pickers and permission prompts reject with `AbortError` when the user cancels. */
export function isAbortError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError';
}

export function isNotFoundError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'NotFoundError';
}
