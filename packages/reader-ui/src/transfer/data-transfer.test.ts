import { describe, expect, it } from 'vitest';
import { importMessage } from './data-transfer';

describe('importMessage', () => {
  const r = (written: Record<string, number>, filesFailed = 0) => ({
    written,
    kept: 0,
    skipped: 0,
    filesFailed,
  });
  it('lists what came, in plain words', () => {
    expect(importMessage(r({ equationNotes: 3, pageInk: 1, folders: 1 }))).toBe(
      'Imported 3 notes, 1 inked page and 1 folder.',
    );
    expect(importMessage(r({ markers: 2 }))).toBe('Imported 2 markers.');
  });
  it('counts tables without a name as other changes', () => {
    expect(importMessage(r({ folderItems: 2, settings: 1, books: 1 }))).toBe(
      'Imported 1 book and 3 other changes.',
    );
  });
  it('says when nothing was new', () => {
    expect(importMessage(r({}))).toBe('Nothing new: this device already had all of it.');
  });
  it('says when images could not be stored', () => {
    expect(importMessage(r({ storedFiles: 2 }, 1))).toBe(
      'Imported 2 images and files. 1 image couldn’t be stored.',
    );
  });
});
