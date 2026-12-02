import { describe, expect, it } from 'vitest';
import { shareResultMessage } from './share-message.ts';

describe('shareResultMessage (T2.4.4)', () => {
  it('says how many went in', () => {
    expect(shareResultMessage({ added: 1, failed: 0 }, 'Robotics')).toEqual({
      text: 'Added one file to “Robotics”.',
      tone: 'info',
    });
    expect(shareResultMessage({ added: 3, failed: 0 }, 'Robotics').text).toBe(
      'Added 3 files to “Robotics”.',
    );
  });

  it('counts the ones that failed, as an error that stays', () => {
    expect(shareResultMessage({ added: 2, failed: 1 }, 'Lab')).toEqual({
      text: 'Added 2 files to “Lab”. One couldn’t be read.',
      tone: 'error',
    });
    expect(shareResultMessage({ added: 1, failed: 4 }, 'Lab').text).toBe(
      'Added one file to “Lab”. 4 couldn’t be read.',
    );
  });

  it('nothing added: a share without files, or every file failed', () => {
    expect(shareResultMessage({ added: 0, failed: 0 }, 'Lab')).toEqual({
      text: 'Nothing was shared that can be added: only files go into folders.',
      tone: 'error',
    });
    expect(shareResultMessage({ added: 0, failed: 2 }, 'Lab').text).toBe(
      'Nothing could be added to “Lab”. Try sharing again.',
    );
  });
});
