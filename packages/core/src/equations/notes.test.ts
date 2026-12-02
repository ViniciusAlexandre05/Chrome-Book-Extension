import { describe, expect, it } from 'vitest';
import { compareLabels } from './resolve.ts';
import { noteExcerpt, sortNotes } from './notes.ts';

const n = (label: string, updatedAt: number, text = 'x') => ({ label, text, updatedAt });

describe('compareLabels', () => {
  it('orders labels as the book does', () => {
    const labels = ['A.1', '2.1', '1.10', '3.6a', '1.2', '3.6'];
    expect([...labels].sort(compareLabels)).toEqual(['1.2', '1.10', '2.1', '3.6', '3.6a', 'A.1']);
  });
});

describe('sortNotes', () => {
  const notes = [n('2.1', 300), n('1.10', 100), n('1.2', 200), n('9.9', 400, '   \n')];
  it('by label, hiding blank notes', () => {
    expect(sortNotes(notes, 'label').map((x) => x.label)).toEqual(['1.2', '1.10', '2.1']);
  });
  it('a handwritten note with no text is still a note (T2.3.2)', () => {
    const inked = { ...n('5.1', 50, ''), handwritten: true };
    expect(sortNotes([...notes, inked], 'label').map((x) => x.label)).toEqual([
      '1.2',
      '1.10',
      '2.1',
      '5.1',
    ]);
  });
  it('by date, most recent first', () => {
    expect(sortNotes(notes, 'date').map((x) => x.label)).toEqual(['2.1', '1.2', '1.10']);
  });
  it('breaks date ties by label', () => {
    expect(sortNotes([n('2.1', 5), n('1.1', 5)], 'date').map((x) => x.label)).toEqual([
      '1.1',
      '2.1',
    ]);
  });
  it('does not reorder its input', () => {
    const input = [n('2.1', 1), n('1.1', 2)];
    sortNotes(input, 'label');
    expect(input[0]?.label).toBe('2.1');
  });
});

describe('noteExcerpt', () => {
  it('collapses whitespace', () => {
    expect(noteExcerpt('  rotation\n\n  matrix  ')).toBe('rotation matrix');
  });
  it('cuts long notes at a word', () => {
    expect(noteExcerpt('the rotation matrix about the z axis', 20)).toBe('the rotation matrix…');
  });
  it('cuts mid-word when there is no space near the end', () => {
    expect(noteExcerpt('a'.repeat(30), 10)).toBe(`${'a'.repeat(10)}…`);
  });
});
