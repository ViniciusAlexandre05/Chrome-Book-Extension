import { describe, expect, it } from 'vitest';
import { encodeStrokes } from './codec.ts';
import { denseInkPage } from './test-strokes.ts';

describe('ink storage budget (§5.4)', () => {
  it('a heavily annotated 1,000-page book stays under 20 MB of ink', () => {
    // Pages differ only by seed; 20 distinct pages give the per-page size without encoding 1,000.
    const sizes = Array.from({ length: 20 }, (_, s) => encodeStrokes(denseInkPage(s)).length);
    const perPage = sizes.reduce((a, b) => a + b, 0) / sizes.length;
    const bookMB = (perPage * 1000) / (1024 * 1024);
    expect(bookMB).toBeLessThan(20);
    expect(bookMB).toBeGreaterThan(1); // the stress page really is dense (guards the fixture)
  });
});
