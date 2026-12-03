import type { Book } from '@reader/core';
import type { RecordData, RecordEnv } from './records.ts';

let dbCounter = 0;
/** A fresh database name per test, so tests never see each other's rows. */
export const uniqueDbName = () => `test-${++dbCounter}-${Math.random().toString(36).slice(2)}`;

/** Deterministic clock and ids; `advance` moves time forward. */
export function testEnv(
  start = 1_000,
  /** Ids differ per device in tests with two databases. */
  idPrefix = '00000000-0000-4000-8000-',
): RecordEnv & { advance(ms: number): void; set(t: number): void } {
  let t = start;
  let n = 0;
  return {
    now: () => t,
    uuid: () => `${idPrefix}${String(++n).padStart(12, '0')}`,
    advance: (ms) => (t += ms),
    set: (v) => (t = v),
  };
}

export function bookData(overrides: Partial<RecordData<Book>> = {}): RecordData<Book> {
  return {
    title: 'Synthetic Book',
    fileName: 'book.pdf',
    fileSize: 1234,
    fingerprint: 'fp-1',
    sha256: null,
    pageCount: 3,
    pageSizes: [
      [612, 792],
      [612, 792],
      [612, 792],
    ],
    lastOpenedAt: 0,
    indexVersion: 0,
    folderIds: [],
    handleKey: null,
    lastPosition: null,
    ...overrides,
  };
}
