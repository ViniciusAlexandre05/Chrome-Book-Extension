import { describe, expect, it } from 'vitest';
import { checkRange, classifyDevice, guessMimeType, PlatformError } from './platform';

describe('checkRange', () => {
  it('accepts ranges inside the file, end exclusive', () => {
    expect(() => checkRange(0, 10, 10)).not.toThrow();
    expect(() => checkRange(3, 7, 10)).not.toThrow();
    expect(() => checkRange(10, 10, 10)).not.toThrow(); // empty range at EOF
    expect(() => checkRange(0, 0, 0)).not.toThrow(); // empty file
  });

  it.each([
    [-1, 5, 10],
    [5, 4, 10],
    [0, 11, 10],
    [11, 11, 10],
    [0.5, 4, 10],
    [0, Number.NaN, 10],
    [0, Number.POSITIVE_INFINITY, 10],
  ])('rejects start=%s end=%s size=%s with a range PlatformError', (start, end, size) => {
    try {
      checkRange(start, end, size);
      expect.unreachable('checkRange should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(PlatformError);
      expect((e as PlatformError).code).toBe('range');
    }
  });
});

describe('classifyDevice', () => {
  it('desktop: fine primary pointer, even with a touchscreen (touch laptop)', () => {
    expect(
      classifyDevice({
        primaryPointerCoarse: false,
        maxTouchPoints: 10,
        screenShortSideCssPx: 1080,
      }),
    ).toBe('desktop');
  });

  it('desktop: coarse pointer reported but no touch points (odd VMs)', () => {
    expect(
      classifyDevice({ primaryPointerCoarse: true, maxTouchPoints: 0, screenShortSideCssPx: 800 }),
    ).toBe('desktop');
  });

  it('tablet: coarse primary pointer with touch (Tab S6 Lite in Chrome)', () => {
    expect(
      classifyDevice({ primaryPointerCoarse: true, maxTouchPoints: 5, screenShortSideCssPx: 600 }),
    ).toBe('tablet');
  });
});

describe('guessMimeType', () => {
  it('keeps a reported type', () => {
    expect(guessMimeType('x.bin', 'application/pdf')).toBe('application/pdf');
  });
  it('infers PDF from the extension, case-insensitively', () => {
    expect(guessMimeType('Book.PDF', '')).toBe('application/pdf');
  });
  it('falls back to octet-stream', () => {
    expect(guessMimeType('notes', '')).toBe('application/octet-stream');
  });
});

describe('PlatformError', () => {
  it('carries a code and is an Error', () => {
    const e = new PlatformError('permission-denied', 'nope');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('PlatformError');
    expect(e.code).toBe('permission-denied');
    expect(e.message).toBe('nope');
  });
});
