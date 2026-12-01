import { describe, expect, it } from 'vitest';
import { formatMb, formatProgress } from './update-text';

describe('update text', () => {
  it('formats sizes in MB', () => {
    expect(formatMb(0)).toBe('0.0 MB');
    expect(formatMb(12_345_678)).toBe('12.3 MB');
    expect(formatMb(123_456_789)).toBe('123 MB');
    expect(formatMb(-5)).toBe('0.0 MB');
  });
  it('formats progress', () => {
    expect(formatProgress(1_500_000, 45_600_000)).toBe('1.5 / 45.6 MB');
  });
});
