import { describe, expect, it } from 'vitest';
import { readerUrlFor } from './open-in-reader.ts';

const VIEWER = 'chrome-extension://abc/viewer.html';

describe('readerUrlFor', () => {
  it('opens a web PDF in the reader', () => {
    expect(readerUrlFor('https://example.com/books/robotics.pdf', VIEWER)).toBe(
      `${VIEWER}?file=${encodeURIComponent('https://example.com/books/robotics.pdf')}`,
    );
  });

  it('opens a local PDF in the reader', () => {
    const local = 'file:///C:/Users/me/Downloads/Craig%20Robotics.pdf';
    expect(readerUrlFor(local, VIEWER)).toBe(`${VIEWER}?file=${encodeURIComponent(local)}`);
  });

  it('keeps the query (signed download links) but drops the #page fragment', () => {
    expect(readerUrlFor('https://arxiv.org/pdf/2101.00001?v=2#page=4', VIEWER)).toBe(
      `${VIEWER}?file=${encodeURIComponent('https://arxiv.org/pdf/2101.00001?v=2')}`,
    );
  });

  it('opens the start screen for tabs that cannot hold a PDF', () => {
    for (const url of [
      undefined,
      '',
      'chrome://newtab/',
      'about:blank',
      'not a url',
      'data:text/plain,x',
    ]) {
      expect(readerUrlFor(url, VIEWER)).toBe(VIEWER);
    }
  });

  it('does not wrap the reader in itself', () => {
    const already = `${VIEWER}?file=${encodeURIComponent('https://x.org/a.pdf')}`;
    expect(readerUrlFor(already, VIEWER)).toBe(already);
  });
});
