import { describe, expect, it } from 'vitest';
import { compareVersions, entriesBetween, parseChangelog, parseChanges } from './changelog';

const MD = `# Changelog

Intro text that is not a version.

## 0.2.2

### Significant
- **Update log**: see what changed before and after updating.
- Two-line item that
  wraps onto a second line.

### Minor
- Fixed \`a\` typo.

## 0.2.1-test1

- Test version only.

## 0.2.0

- **In-app updates**: the start screen has an App updates section.
- Study folders.
`;

describe('parseChangelog', () => {
  it('reads structured and plain sections, newest first as written', () => {
    const log = parseChangelog(MD);
    expect(log.map((e) => e.version)).toEqual(['0.2.2', '0.2.1-test1', '0.2.0']);
    expect(log[0]).toEqual({
      version: '0.2.2',
      structured: true,
      significant: [
        'Update log: see what changed before and after updating.',
        'Two-line item that wraps onto a second line.',
      ],
      minor: ['Fixed a typo.'],
    });
    expect(log[2]).toEqual({
      version: '0.2.0',
      structured: false,
      significant: [
        'In-app updates: the start screen has an App updates section.',
        'Study folders.',
      ],
      minor: [],
    });
  });

  it('ignores junk and empty input', () => {
    expect(parseChangelog('')).toEqual([]);
    expect(parseChangelog('## not-a-version\n- x')).toEqual([]);
    expect(parseChangelog('## 1.0\n\n')).toEqual([
      { version: '1.0', structured: false, significant: [], minor: [] },
    ]);
  });

  it('handles CRLF line endings and "*" bullets', () => {
    const log = parseChangelog('## 1.0.0\r\n### Minor\r\n* one\r\n* two\r\n');
    expect(log[0]?.minor).toEqual(['one', 'two']);
    expect(log[0]?.structured).toBe(true);
  });
});

describe('parseChanges', () => {
  it('splits a section body into significant and minor', () => {
    expect(parseChanges('### Significant\n- a\n### Minor\n- b')).toEqual({
      structured: true,
      significant: ['a'],
      minor: ['b'],
    });
  });
  it('a section with only Minor is still structured', () => {
    expect(parseChanges('### Minor\n- b')).toEqual({
      structured: true,
      significant: [],
      minor: ['b'],
    });
  });
});

describe('compareVersions', () => {
  it('orders numerically, a release after its test versions, test2 < test10', () => {
    const sorted = [
      '0.2.10',
      '0.2.9',
      '0.2.1',
      '0.2.1-test1',
      '0.2.1-test10',
      '0.2.1-test2',
      '1.0',
    ].sort(compareVersions);
    expect(sorted).toEqual([
      '0.2.1-test1',
      '0.2.1-test2',
      '0.2.1-test10',
      '0.2.1',
      '0.2.9',
      '0.2.10',
      '1.0',
    ]);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
    expect(compareVersions('v1.3.0', '1.2.9')).toBeGreaterThan(0);
  });
  it('puts unparsable versions first', () => {
    expect(compareVersions('junk', '0.0.1')).toBeLessThan(0);
    expect(compareVersions('junk', 'junk')).toBe(0);
  });
});

describe('entriesBetween', () => {
  it('returns versions after `from` up to and including `to`, newest first', () => {
    const log = parseChangelog(MD);
    expect(entriesBetween(log, '0.2.0', '0.2.2').map((e) => e.version)).toEqual([
      '0.2.2',
      '0.2.1-test1',
    ]);
    expect(entriesBetween(log, '0.2.1-test1', '0.2.2').map((e) => e.version)).toEqual(['0.2.2']);
    expect(entriesBetween(log, null, '0.2.0').map((e) => e.version)).toEqual(['0.2.0']);
    expect(entriesBetween(log, '0.2.2', '0.2.2')).toEqual([]);
  });
});
