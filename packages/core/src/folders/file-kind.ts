/**
 * What a file added to a folder becomes (§9.1, T2.4.3c): PDFs are books (read in the reader),
 * images the WebView can decode open in the image viewer, anything else is a stored file opened
 * with another app.
 */
export type FolderFileKind = 'book' | 'image' | 'file';

/** Images every Chromium WebView decodes (HEIC and TIFF aren't among them). */
const VIEWABLE_IMAGES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
]);

const BY_EXTENSION: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  // Source files: text/plain lets more viewer apps offer to open them.
  py: 'text/plain',
  m: 'text/plain',
  c: 'text/plain',
  cpp: 'text/plain',
  h: 'text/plain',
  js: 'text/plain',
  ts: 'text/plain',
  tex: 'text/plain',
  json: 'application/json',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

/** Lower-case extension without the dot; '' when there is none (or only a leading dot). */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** The reported type when there is one, else a guess from the extension. */
export function mimeFromName(name: string, reported: string): string {
  if (reported) return reported;
  return BY_EXTENSION[fileExtension(name)] ?? 'application/octet-stream';
}

export function folderFileKind(name: string, reported: string): FolderFileKind {
  const ext = fileExtension(name);
  if (ext === 'pdf' || reported === 'application/pdf') return 'book';
  // The extension decides over a generic reported type ("application/octet-stream").
  const mime = BY_EXTENSION[ext] ?? reported;
  return VIEWABLE_IMAGES.has(mime) ? 'image' : 'file';
}

/** "1.5 KB", "5.0 MB": 1024-based, one decimal above bytes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit] ?? 'TB'}`;
}
