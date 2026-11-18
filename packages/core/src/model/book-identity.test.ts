import { describe, expect, it } from 'vitest';
import {
  bookTitle,
  fillPageSizes,
  reconcileHash,
  reopenChanges,
  type ObservedBook,
} from './book-identity.ts';
import type { Book } from './records.ts';

const stored: Book = {
  id: 'b1',
  createdAt: 1,
  updatedAt: 1,
  deleted: false,
  title: 'Robotics',
  fileName: 'robotics.pdf',
  fileSize: 1000,
  fingerprint: 'fp',
  sha256: 'abc',
  pageCount: 10,
  pageSizes: [[612, 792]],
  lastOpenedAt: 5,
  indexVersion: 0,
  folderIds: [],
  handleKey: null,
  lastPosition: null,
};
const observed: ObservedBook = {
  fingerprint: 'fp',
  fileName: 'robotics (1).pdf',
  fileSize: 1000,
  pageCount: 10,
  metadataTitle: null,
};

describe('bookTitle', () => {
  it('prefers a meaningful metadata title', () => {
    expect(bookTitle('x.pdf', 'Introduction to Robotics')).toBe('Introduction to Robotics');
  });
  it.each(['', '  ', 'Untitled', 'Microsoft Word - ch1.doc', 'scan_0001.pdf', 'ab', null])(
    'falls back to the file name for %j',
    (meta) => {
      expect(bookTitle('Craig Robotics.pdf', meta)).toBe('Craig Robotics');
    },
  );
  it('never returns an empty title', () => {
    expect(bookTitle('.pdf', null)).toBe('Untitled');
  });
});

describe('reopenChanges', () => {
  it('only bumps lastOpenedAt and the current file name for the same file', () => {
    const r = reopenChanges(stored, observed, 99);
    expect(r).toEqual({
      changes: { lastOpenedAt: 99, fileName: 'robotics (1).pdf' },
      contentChanged: false,
    });
  });
  it('resets size-dependent data when the file was edited', () => {
    const r = reopenChanges(stored, { ...observed, fileSize: 2000, pageCount: 12 }, 99);
    expect(r.contentChanged).toBe(true);
    expect(r.changes).toMatchObject({ fileSize: 2000, pageCount: 12, pageSizes: [], sha256: null });
  });
});

describe('reconcileHash', () => {
  it('stores, confirms or reports a change', () => {
    expect(reconcileHash(null, 'a')).toEqual({ kind: 'store' });
    expect(reconcileHash('a', 'a')).toEqual({ kind: 'same' });
    expect(reconcileHash('a', 'b')).toEqual({ kind: 'changed', previous: 'a' });
  });
});

describe('fillPageSizes', () => {
  it('fills unknown pages with the first known size', () => {
    expect(fillPageSizes([undefined, [500, 700]], 3)).toEqual([
      [500, 700],
      [500, 700],
      [500, 700],
    ]);
  });
  it('keeps known sizes and uses Letter when nothing is known', () => {
    expect(fillPageSizes([[1, 2], undefined, [3, 4]], 3)).toEqual([
      [1, 2],
      [1, 2],
      [3, 4],
    ]);
    expect(fillPageSizes([], 1)).toEqual([[612, 792]]);
  });
});
