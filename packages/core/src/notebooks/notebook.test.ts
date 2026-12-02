import { describe, expect, it } from 'vitest';
import {
  cleanNotebookTitle,
  defaultNotebookTitle,
  normalizePageOrder,
  notebookZoom,
  NOTEBOOK_PAGE_SIZE,
  NOTEBOOK_TITLE_MAX,
  shiftAfterRemove,
  shiftForInsert,
  templateRules,
} from './notebook.ts';

describe('templateRules', () => {
  it('blank has no lines', () => {
    expect(templateRules('blank').spacing).toBe(0);
  });
  it('lined has horizontal lines below a header band', () => {
    const r = templateRules('lined');
    expect(r.spacing).toBeGreaterThan(0);
    expect(r.top).toBeGreaterThan(0);
    expect(r.columns).toBe(false);
  });
  it('grid rules both ways from the top', () => {
    const r = templateRules('grid');
    expect(r.columns).toBe(true);
    expect(r.top).toBe(0);
  });
});

describe('cleanNotebookTitle', () => {
  it('trims and collapses whitespace', () => {
    expect(cleanNotebookTitle('  Lecture \n 3  ')).toBe('Lecture 3');
  });
  it('rejects empty titles', () => {
    expect(cleanNotebookTitle('   ')).toBeNull();
  });
  it('caps the length', () => {
    expect(cleanNotebookTitle('x'.repeat(200))?.length).toBe(NOTEBOOK_TITLE_MAX);
  });
});

describe('defaultNotebookTitle', () => {
  it('starts at "Notebook"', () => {
    expect(defaultNotebookTitle([])).toBe('Notebook');
  });
  it('numbers past taken names, ignoring case', () => {
    expect(defaultNotebookTitle(['notebook', 'Notebook 2'])).toBe('Notebook 3');
  });
  it('fills the first free number', () => {
    expect(defaultNotebookTitle(['Notebook', 'Notebook 3'])).toBe('Notebook 2');
  });
});

describe('notebookZoom', () => {
  it('fits the available width', () => {
    expect(notebookZoom(595, NOTEBOOK_PAGE_SIZE[0])).toBeCloseTo(1);
  });
  it('caps the page width on wide panes', () => {
    expect(notebookZoom(2000, 600, 900)).toBeCloseTo(1.5);
  });
  it('keeps a minimum width on tiny panes', () => {
    expect(notebookZoom(10, 160)).toBeCloseTo(1);
  });
  it('survives a zero page width', () => {
    expect(notebookZoom(500, 0)).toBe(1);
  });
});

describe('page order', () => {
  const pages = [
    { id: 'a', index: 0 },
    { id: 'b', index: 1 },
    { id: 'c', index: 2 },
  ];
  it('moves the pages after a removed one up', () => {
    expect(shiftAfterRemove(pages, 0)).toEqual([
      { id: 'b', index: 0 },
      { id: 'c', index: 1 },
    ]);
    expect(shiftAfterRemove(pages, 2)).toEqual([]);
  });
  it('moves pages down for an insert, last first', () => {
    expect(shiftForInsert(pages, 1)).toEqual([
      { id: 'c', index: 3 },
      { id: 'b', index: 2 },
    ]);
    expect(shiftForInsert(pages, 3)).toEqual([]);
  });
  it('orders duplicates by age', () => {
    const out = normalizePageOrder([
      { id: 'new', index: 1, createdAt: 5 },
      { id: 'old', index: 1, createdAt: 1 },
      { id: 'first', index: 0, createdAt: 9 },
    ]);
    expect(out.map((p) => p.id)).toEqual(['first', 'old', 'new']);
  });
});
