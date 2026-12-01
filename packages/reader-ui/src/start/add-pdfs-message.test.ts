import { describe, expect, it } from 'vitest';
import { addPdfsMessage } from './add-pdfs-message';

describe('addPdfsMessage', () => {
  it('says nothing when everything simply went in', () => {
    expect(addPdfsMessage({ added: 3, failed: 0, keptBoth: 0 })).toBeNull();
  });
  it('counts failures, says where moved books went, and when originals stayed', () => {
    expect(addPdfsMessage({ added: 1, failed: 1, keptBoth: 0 })).toBe(
      'One file couldn’t be added (not a readable PDF?).',
    );
    expect(
      addPdfsMessage({ added: 2, failed: 0, keptBoth: 0, location: 'Documents/Reader/R' }),
    ).toBe('Moved to Documents/Reader/R.');
    expect(
      addPdfsMessage({ added: 2, failed: 2, keptBoth: 2, location: 'Documents/Reader/R' }),
    ).toBe(
      '2 files couldn’t be added (not readable PDFs?). 2 originals couldn’t be deleted, so both copies are kept (the new one is in Documents/Reader/R).',
    );
  });
});
