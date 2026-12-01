import { describe, expect, it } from 'vitest';
import { parseUpdateState } from './update-state';

describe('parseUpdateState', () => {
  it('reads a full state from the plugin', () => {
    const s = parseUpdateState({
      versionName: '0.2.0',
      versionCode: 2,
      checking: false,
      available: {
        tag: 'v0.3.0',
        versionName: '0.3.0',
        versionCode: 3,
        date: '2026-12-01',
        notes: 'New: updates',
        size: 1234,
        prerelease: false,
        significant: ['Big', 7],
        minor: ['Small'],
      },
      versions: [
        { tag: 'v0.3.0', versionName: '0.3.0', versionCode: 3, relation: 'newer', size: 1 },
        { tag: 'v0.2.0', versionCode: 2, relation: 'installed' },
      ],
      download: { tag: 'v0.3.0', done: 10, total: 1234 },
      installing: true,
      updatedTo: { version: '0.2.0', notes: 'hi', from: '0.1.0' },
    });
    expect(s.versionName).toBe('0.2.0');
    expect(s.available).toEqual({
      tag: 'v0.3.0',
      versionName: '0.3.0',
      versionCode: 3,
      date: '2026-12-01',
      notes: 'New: updates',
      size: 1234,
      prerelease: false,
      changes: { structured: true, significant: ['Big'], minor: ['Small'] },
    });
    expect(s.versions?.map((v) => [v.versionName, v.relation])).toEqual([
      ['0.3.0', 'newer'],
      ['0.2.0', 'installed'],
    ]);
    expect(s.download).toEqual({ tag: 'v0.3.0', done: 10, total: 1234 });
    expect(s.installing).toBe(true);
    expect(s.updatedTo).toEqual({ version: '0.2.0', notes: 'hi', from: '0.1.0' });
    expect(s.versions?.[0]?.changes).toBeNull();
  });

  it('treats missing keys (native drops nulls) as null / false', () => {
    const s = parseUpdateState({ versionName: '0.2.0', versionCode: 2 });
    expect(s).toMatchObject({
      checking: false,
      status: null,
      available: null,
      versions: null,
      download: null,
      error: null,
      info: null,
      updatedTo: null,
    });
  });

  it('survives junk without throwing', () => {
    expect(parseUpdateState(null).versionName).toBe('?');
    const s = parseUpdateState({
      versionCode: 'x',
      available: { notes: 'no tag' },
      versions: [{ tag: 'v1', relation: 'sideways' }, 3],
      download: { done: 5 },
    });
    expect(s.versionCode).toBe(0);
    expect(s.available).toBeNull();
    expect(s.versions).toEqual([]);
    expect(s.download).toBeNull();
  });
});
