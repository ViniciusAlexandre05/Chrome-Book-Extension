import { describe, expect, it } from 'vitest';
import type { EquationEntry } from '../model/records.ts';
import {
  annotationCounts,
  annotationRows,
  filterAnnotations,
  type BookAnnotations,
} from './annotations.ts';

const entry = (label: string, page: number): EquationEntry => ({
  label,
  page,
  bbox: [0, 0, 10, 10],
  confidence: 1,
});

const robotics: BookAnnotations = {
  book: { id: 'b1', title: 'Robotics' },
  notes: [
    { id: 'n1', label: '3.6', text: 'Jacobian', handwritten: false, updatedAt: 5 },
    { id: 'n2', label: '1.2', text: '  ', handwritten: true, updatedAt: 6 },
    { id: 'n3', label: '2.1', text: '   ', handwritten: false, updatedAt: 7 }, // blank: no note
    { id: 'n4', label: '9.9', text: 'unknown label', handwritten: false, updatedAt: 8 },
  ],
  markers: [{ id: 'm1', name: 'Ch. 3', page: 40, pageOffset: 12, zoom: 1.5, updatedAt: 1 }],
  ink: [
    { id: 'i1', page: 40, updatedAt: 2 },
    { id: 'i2', page: 3, updatedAt: 3 },
  ],
  // (3.6) is defined on p. 40 and cited again later: the note belongs where it's defined.
  entries: [entry('1.2', 3), entry('3.6', 40), entry('3.6', 90)],
};

const control: BookAnnotations = {
  book: { id: 'b2', title: 'Control' },
  notes: [{ id: 'n5', label: '1.1', text: 'Laplace', handwritten: false, updatedAt: 9 }],
  markers: [],
  ink: [],
  entries: [entry('1.1', 0)],
};

describe('annotationRows (T2.4.5)', () => {
  it('book by book, by page; on a page markers, then notes, then ink; unknown pages last', () => {
    const rows = annotationRows([robotics, control]);
    expect(rows.map((r) => r.id)).toEqual(['n2', 'i2', 'm1', 'n1', 'i1', 'n4', 'n5']);
  });

  it('leaves out blank notes but keeps handwriting-only ones', () => {
    const ids = annotationRows([robotics]).map((r) => r.id);
    expect(ids).not.toContain('n3');
    expect(ids).toContain('n2');
  });

  it('each row says where to open the book', () => {
    const rows = annotationRows([robotics]);
    const by = (id: string) => rows.find((r) => r.id === id);
    expect(by('m1')?.target).toEqual({ page: 40, pageOffset: 12, zoom: 1.5 });
    expect(by('n1')?.target).toEqual({ page: 40, label: '3.6' });
    expect(by('n1')?.page).toBe(40);
    expect(by('n4')).toMatchObject({ page: null, target: { label: '9.9' } });
    expect(by('i2')?.target).toEqual({ page: 3, pageOffset: 0 });
    expect(by('i2')?.bookTitle).toBe('Robotics');
  });

  it('no books, no rows', () => {
    expect(annotationRows([])).toEqual([]);
  });
});

describe('filterAnnotations and annotationCounts', () => {
  const rows = annotationRows([robotics, control]);

  it('filters by book, by type, or both', () => {
    expect(filterAnnotations(rows, { bookId: null, kind: null })).toHaveLength(7);
    expect(filterAnnotations(rows, { bookId: 'b2', kind: null }).map((r) => r.id)).toEqual(['n5']);
    expect(filterAnnotations(rows, { bookId: null, kind: 'ink' }).map((r) => r.id)).toEqual([
      'i2',
      'i1',
    ]);
    expect(filterAnnotations(rows, { bookId: 'b2', kind: 'marker' })).toEqual([]);
  });

  it('counts each type', () => {
    expect(annotationCounts(rows)).toEqual({ note: 4, marker: 1, ink: 2 });
    expect(annotationCounts([])).toEqual({ note: 0, marker: 0, ink: 0 });
  });
});
