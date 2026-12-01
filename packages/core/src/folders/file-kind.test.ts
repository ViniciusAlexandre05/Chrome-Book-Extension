import { describe, expect, it } from 'vitest';
import { fileExtension, folderFileKind, formatBytes, mimeFromName } from './file-kind.ts';

describe('folderFileKind (T2.4.3c)', () => {
  it('PDFs become books, whatever the reported type', () => {
    expect(folderFileKind('Notes.PDF', '')).toBe('book');
    expect(folderFileKind('x.pdf', 'application/octet-stream')).toBe('book');
    expect(folderFileKind('slides', 'application/pdf')).toBe('book');
  });

  it('images the WebView can show open in the viewer', () => {
    expect(folderFileKind('board.jpg', 'image/jpeg')).toBe('image');
    expect(folderFileKind('board.JPEG', '')).toBe('image');
    expect(folderFileKind('d.png', '')).toBe('image');
    expect(folderFileKind('d.webp', '')).toBe('image');
    expect(folderFileKind('d.gif', 'image/gif')).toBe('image');
  });

  it("images it can't show (HEIC, TIFF) and everything else are files", () => {
    expect(folderFileKind('IMG_1.heic', 'image/heic')).toBe('file');
    expect(folderFileKind('scan.tiff', 'image/tiff')).toBe('file');
    expect(folderFileKind('report.docx', '')).toBe('file');
    expect(folderFileKind('kinematics.py', 'text/x-python')).toBe('file');
    expect(folderFileKind('noext', '')).toBe('file');
  });
});

describe('mimeFromName', () => {
  it('keeps a reported type, else guesses from the extension', () => {
    expect(mimeFromName('a.py', 'text/x-python')).toBe('text/x-python');
    expect(mimeFromName('a.png', '')).toBe('image/png');
    expect(mimeFromName('a.docx', '')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(mimeFromName('a.m', '')).toBe('text/plain');
    expect(mimeFromName('a.unknownext', '')).toBe('application/octet-stream');
  });
});

describe('fileExtension and formatBytes', () => {
  it('extension in lower case, or empty', () => {
    expect(fileExtension('A.Tar.GZ')).toBe('gz');
    expect(fileExtension('README')).toBe('');
    expect(fileExtension('.bashrc')).toBe('');
  });

  it('sizes read like a file manager', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(3.2 * 1024 ** 3)).toBe('3.2 GB');
  });
});
