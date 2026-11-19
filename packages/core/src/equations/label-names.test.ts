import { describe, expect, it } from 'vitest';
import { formatLabel, labelFromOcr, nameLabels, parseLabel } from './label-names.ts';

describe('parseLabel', () => {
  it.each([
    ['(4.43)', '4.43'],
    ['4.43', '4.43'],
    ['( 4 . 43 )', '4.43'],
    ['(4.43a)', '4.43a'],
    ['(A.1)', 'A.1'],
    ['(12.105)', '12.105'],
    ['(4.43', '4.43'], // a lost parenthesis is common OCR damage
  ])('%s → %s', (text, label) => {
    expect(formatLabel(parseLabel(text)!)).toBe(label);
  });

  it.each(['', '(4)', '(a)', '(1998)', '4.', 'x4.43', '(4.43.2)', '(4.43)b'])(
    'rejects %j',
    (text) => {
      expect(parseLabel(text)).toBeNull();
    },
  );
});

describe('labelFromOcr', () => {
  it('restores a lost dot after the expected chapter', () => {
    expect(formatLabel(labelFromOcr('243', '2')!)).toBe('2.43');
    expect(formatLabel(labelFromOcr('(243)', '2')!)).toBe('2.43');
    expect(formatLabel(labelFromOcr('1205', '12')!)).toBe('12.5');
  });

  it('refuses to guess without a matching chapter', () => {
    expect(labelFromOcr('243')).toBeNull();
    expect(labelFromOcr('343', '2')).toBeNull();
    expect(labelFromOcr('2', '2')).toBeNull();
    expect(labelFromOcr('243', 'A')).toBeNull();
    expect(labelFromOcr('', '2')).toBeNull();
  });

  it('prefers a reading that already has its dot', () => {
    expect(formatLabel(labelFromOcr('(3.7)', '2')!)).toBe('3.7');
  });
});

describe('nameLabels', () => {
  const names = (blobs: Parameters<typeof nameLabels>[0]) =>
    nameLabels(blobs).map((n) => (n ? `${n.label}:${n.source}` : null));

  it('takes clean text-layer labels as they are', () => {
    expect(names([{ text: '(2.1)' }, { text: '(2.2)' }])).toEqual(['2.1:text', '2.2:text']);
  });

  it('accepts OCR readings that fit between their neighbours', () => {
    expect(names([{ text: '(2.42)' }, { ocr: '(2.43)' }, { text: '(2.44)' }])).toEqual([
      '2.42:text',
      '2.43:ocr',
      '2.44:text',
    ]);
  });

  it('restores the dot in a garbled OCR reading', () => {
    expect(names([{ text: '(2.42)' }, { ocr: '(243)' }, { text: '(2.44)' }])).toEqual([
      '2.42:text',
      '2.43:ocr',
      '2.44:text',
    ]);
  });

  it('rejects OCR that breaks the order and falls back to the sequence', () => {
    // OCR misread 2.43 as 2.48: it doesn't fit before 2.44.
    expect(names([{ text: '(2.42)' }, { ocr: '(2.48)' }, { text: '(2.44)' }])).toEqual([
      '2.42:text',
      '2.43:sequence',
      '2.44:text',
    ]);
  });

  it('names a run of missing labels from the sequence', () => {
    expect(names([{ text: '(2.40)' }, {}, {}, { text: '(2.43)' }])).toEqual([
      '2.40:text',
      '2.41:sequence',
      '2.42:sequence',
      '2.43:text',
    ]);
  });

  it('resolves consecutive OCR labels left to right', () => {
    expect(
      names([{ text: '(2.40)' }, { ocr: '(2.41)' }, { ocr: '(242)' }, { text: '(2.43)' }]),
    ).toEqual(['2.40:text', '2.41:ocr', '2.42:ocr', '2.43:text']);
  });

  it('does not invent a label when the sequence has no room', () => {
    // An extra blob between 2.40 and 2.41 (e.g. a margin note) must not become "2.41".
    expect(names([{ text: '(2.40)' }, {}, { text: '(2.41)' }])).toEqual([
      '2.40:text',
      null,
      '2.41:text',
    ]);
  });

  it('crosses chapter boundaries correctly', () => {
    expect(names([{ text: '(2.98)' }, { ocr: '(3.1)' }, { text: '(3.2)' }])).toEqual([
      '2.98:text',
      '3.1:ocr',
      '3.2:text',
    ]);
    // Last label of a chapter, unread: continue the previous chapter's numbering.
    expect(names([{ text: '(2.97)' }, {}, { text: '(3.1)' }])).toEqual([
      '2.97:text',
      '2.98:sequence',
      '3.1:text',
    ]);
  });

  it('rejects blobs that OCR confidently reads as something else', () => {
    // A year at the end of a line and a section-heading number in the label column.
    expect(
      names([{ text: '(4.1)' }, { ocr: '(1981)' }, { ocr: '4.2' }, { text: '(4.2)' }]),
    ).toEqual(['4.1:text', null, null, '4.2:text']);
    // Even when the heading number would fit the sequence.
    expect(names([{ text: '(4.1)' }, { ocr: '4.3' }, { text: '(4.5)' }])).toEqual([
      '4.1:text',
      null,
      '4.5:text',
    ]);
  });

  it('does not let a rejected blob shift the sequence', () => {
    expect(names([{ text: '(2.40)' }, { ocr: '(1998)' }, {}, { text: '(2.42)' }])).toEqual([
      '2.40:text',
      null,
      '2.41:sequence',
      '2.42:text',
    ]);
  });

  it('accepts a reading with one parenthesis lost', () => {
    expect(names([{ text: '(4.0)' }, { ocr: '4.1)' }, { text: '(4.2)' }])).toEqual([
      '4.0:text',
      '4.1:ocr',
      '4.2:text',
    ]);
  });

  it('only anchors on clean text-layer labels', () => {
    expect(names([{ text: '4.2' }])).toEqual([null]);
  });

  it('handles numbering that restarts (exercises sections, §3.4)', () => {
    // Body 3.1–3.4, then exercises restart at 3.1: OCR on either side of the restart is accepted.
    expect(
      names([
        { text: '(3.3)' },
        { ocr: '(3.4)' },
        { text: '(3.1)' },
        { ocr: '(3.2)' },
        { text: '(3.3)' },
      ]),
    ).toEqual(['3.3:text', '3.4:ocr', '3.1:text', '3.2:ocr', '3.3:text']);
    // An unread label just before a restart continues the numbering before it.
    expect(names([{ text: '(3.3)' }, {}, { text: '(3.1)' }])).toEqual([
      '3.3:text',
      '3.4:sequence',
      '3.1:text',
    ]);
  });

  it('leaves blobs unnamed when there is nothing to anchor them', () => {
    expect(names([{}, { ocr: '(2.5)' }])).toEqual([null, null]);
  });

  it('gives each source its confidence', () => {
    const [a, b, c] = nameLabels([{ text: '(1.1)' }, { ocr: '(1.2)' }, {}]);
    expect([a?.confidence, b?.confidence, c?.confidence]).toEqual([1, 0.9, 0.6]);
  });
});

describe('nameLabels: garbled text-layer readings', () => {
  const names = (blobs: Parameters<typeof nameLabels>[0]) =>
    nameLabels(blobs).map((n) => (n ? `${n.label}:${n.source}` : null));

  it('restores lost parentheses and dots when the reading fits', () => {
    expect(
      names([{ text: '(2.42)' }, { garbled: '243' }, { garbled: '2.44' }, { text: '(2.45)' }]),
    ).toEqual(['2.42:text', '2.43:garbled', '2.44:garbled', '2.45:text']);
  });

  it('drops a garbled reading that does not fit, and never guesses one', () => {
    // "43" could be a page number in the label column: no chapter prefix, so not a label.
    expect(names([{ text: '(2.42)' }, { garbled: '43' }, { text: '(2.43)' }])).toEqual([
      '2.42:text',
      null,
      '2.43:text',
    ]);
    expect(names([{ text: '(2.42)' }, { garbled: '299' }, { text: '(2.44)' }])).toEqual([
      '2.42:text',
      null,
      '2.44:text',
    ]);
  });

  it('prefers our OCR over a garbled reading of the same blob', () => {
    expect(
      names([{ text: '(2.42)' }, { ocr: '(2.43)', garbled: '2A3' }, { text: '(2.44)' }]),
    ).toEqual(['2.42:text', '2.43:ocr', '2.44:text']);
  });
});
