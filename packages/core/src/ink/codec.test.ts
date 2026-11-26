import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  decodeStrokes,
  encodeStrokes,
  INK_FORMAT_VERSION,
  InkCodecError,
  MAX_SLOT,
  PRESSURE_ERROR,
  QUANTUM,
} from './codec.ts';
import { simplifyStroke } from './simplify.ts';
import { POINT_STRIDE, type InkStroke } from './stroke.ts';
import { handwriting } from './test-strokes.ts';

/** Float32 storage adds a little on top of the quantization error at page-size coordinates. */
const COORD_ERROR = QUANTUM / 2 + 1e-3;

const pointsArb = (maxLength: number) =>
  fc
    .array(
      fc.tuple(
        fc.double({ min: -5000, max: 20000, noNaN: true }),
        fc.double({ min: -5000, max: 20000, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
      ),
      { minLength: 0, maxLength },
    )
    .map((ps) => Float32Array.from(ps.flat()));

const strokeArb: fc.Arbitrary<InkStroke> = fc.record({
  tool: fc.constantFrom('pen' as const, 'highlighter' as const),
  slot: fc.integer({ min: 0, max: MAX_SLOT }),
  width: fc.double({ min: 0, max: 600, noNaN: true }),
  points: pointsArb(60),
});

function expectClose(a: InkStroke[], b: InkStroke[]) {
  expect(b.length).toBe(a.length);
  a.forEach((s, i) => {
    const d = b[i];
    if (!d) throw new Error('missing stroke');
    expect(d.tool).toBe(s.tool);
    expect(d.slot).toBe(s.slot);
    expect(Math.abs(d.width - s.width)).toBeLessThanOrEqual(0.005 + 1e-9);
    expect(d.points.length).toBe(s.points.length);
    for (let k = 0; k < s.points.length; k += POINT_STRIDE) {
      expect(Math.abs((d.points[k] ?? NaN) - (s.points[k] ?? NaN))).toBeLessThanOrEqual(
        COORD_ERROR,
      );
      expect(Math.abs((d.points[k + 1] ?? NaN) - (s.points[k + 1] ?? NaN))).toBeLessThanOrEqual(
        COORD_ERROR,
      );
      expect(Math.abs((d.points[k + 2] ?? NaN) - (s.points[k + 2] ?? NaN))).toBeLessThanOrEqual(
        PRESSURE_ERROR + 1e-6,
      );
    }
  });
}

describe('ink codec', () => {
  it('round-trips an empty page', () => {
    const bytes = encodeStrokes([]);
    expect(bytes[0]).toBe(INK_FORMAT_VERSION);
    expect(decodeStrokes(bytes)).toEqual([]);
  });

  it('round-trips a simple stroke exactly at the quantum', () => {
    const s: InkStroke = {
      tool: 'highlighter',
      slot: 2,
      width: 1.25,
      points: Float32Array.from([10, 20, 0, 10.1, 20.2, 0.5, 11.5, 19, 1]),
    };
    const [d] = decodeStrokes(encodeStrokes([s]));
    expect(d?.tool).toBe('highlighter');
    expect(d?.slot).toBe(2);
    expect(d?.width).toBeCloseTo(1.25, 6);
    expect(Array.from(d?.points ?? [])).toEqual(
      [10, 20, 0, 10.1, 20.2, 128 / 255, 11.5, 19, 1].map(Math.fround),
    );
  });

  it('keeps a one-point stroke (a dot)', () => {
    const s: InkStroke = { tool: 'pen', slot: 0, width: 2, points: Float32Array.from([5, 5, 1]) };
    expectClose([s], decodeStrokes(encodeStrokes([s])));
  });

  it('escapes deltas too large for 16 bits', () => {
    const s: InkStroke = {
      tool: 'pen',
      slot: 1,
      width: 1,
      // 0 → 4000 pt is 40000 quanta, more than an Int16 holds, in both directions.
      points: Float32Array.from([
        0, 0, 0.5, 4000, -4000, 0.5, -4000, 4000, 0.5, -3999.9, 4000, 0.5,
      ]),
    };
    expectClose([s], decodeStrokes(encodeStrokes([s])));
  });

  it('a delta of exactly the escape value is escaped, not misread', () => {
    // -32768 quanta is the escape code itself.
    const s: InkStroke = {
      tool: 'pen',
      slot: 0,
      width: 1,
      points: Float32Array.from([3276.8, 0, 0.5, 0, 0, 0.5, 0, -3276.8, 0.5, 0, 0, 0.5]),
    };
    expectClose([s], decodeStrokes(encodeStrokes([s])));
  });

  it('clamps pressure and width into range', () => {
    const s: InkStroke = {
      tool: 'pen',
      slot: 0,
      width: 1e6,
      points: Float32Array.from([0, 0, -1, 1, 1, 2]),
    };
    const [d] = decodeStrokes(encodeStrokes([s]));
    expect(d?.width).toBeCloseTo(655.35, 4);
    expect(d?.points[2]).toBe(0);
    expect(d?.points[5]).toBe(1);
  });

  it('property: decode(encode(x)) stays within the quantization error', () => {
    fc.assert(
      fc.property(fc.array(strokeArb, { maxLength: 12 }), (strokes) => {
        expectClose(strokes, decodeStrokes(encodeStrokes(strokes)));
      }),
      { numRuns: 300 },
    );
  });

  it('property: encoding is deterministic and stable on re-encode', () => {
    fc.assert(
      fc.property(fc.array(strokeArb, { maxLength: 6 }), (strokes) => {
        const once = encodeStrokes(strokes);
        expect(encodeStrokes(strokes)).toEqual(once);
        // Decoded values sit on the grid, so re-encoding them gives the same bytes.
        expect(encodeStrokes(decodeStrokes(once))).toEqual(once);
      }),
      { numRuns: 200 },
    );
  });

  it('property: simplified handwriting averages ≤ 6 bytes per point', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            seed: fc.integer(),
            // Words and symbols; a page of nothing but 2-point dashes would be 7 bytes/point.
            n: fc.integer({ min: 20, max: 400 }),
            // Letter-sized curves: a 2–6 pt radius at 0.2–0.8 pt per sample.
            curl: fc.double({ min: 0.06, max: 0.3, noNaN: true }),
            x: fc.double({ min: 0, max: 600, noNaN: true }),
            y: fc.double({ min: 0, max: 800, noNaN: true }),
          }),
          { minLength: 10, maxLength: 40 },
        ),
        (specs) => {
          const strokes: InkStroke[] = specs.map((p, i) => ({
            tool: i % 5 === 0 ? 'highlighter' : 'pen',
            slot: i % 4,
            width: 0.6,
            points: simplifyStroke(handwriting(p.seed, p.n, p.curl, p.x, p.y)),
          }));
          const points = strokes.reduce((n, s) => n + s.points.length / POINT_STRIDE, 0);
          expect(encodeStrokes(strokes).length / points).toBeLessThanOrEqual(6);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('a short dash costs 7 bytes per point (the 4-byte stroke header)', () => {
    const dash: InkStroke = {
      tool: 'pen',
      slot: 0,
      width: 0.6,
      points: Float32Array.from([0, 0, 0.5, 8, 0, 0.5]),
    };
    const page = Array.from({ length: 100 }, () => dash);
    expect((encodeStrokes(page).length - 2) / 200).toBe(7);
  });

  it('a heavily inked page is far smaller than JSON', () => {
    const strokes: InkStroke[] = Array.from({ length: 500 }, (_, i) => ({
      tool: 'pen',
      slot: i % 4,
      width: 0.6,
      points: simplifyStroke(handwriting(i + 1, 80, 0.08, (i % 20) * 25, Math.floor(i / 20) * 30)),
    }));
    const points = strokes.reduce((n, s) => n + s.points.length / POINT_STRIDE, 0);
    const bytes = encodeStrokes(strokes).length;
    expect(bytes / points).toBeLessThan(6);
    const json = JSON.stringify(strokes.map((s) => ({ ...s, points: Array.from(s.points) })));
    expect(bytes * 4).toBeLessThan(json.length);
  });

  describe('errors', () => {
    const good = encodeStrokes([
      { tool: 'pen', slot: 1, width: 1, points: Float32Array.from([0, 0, 0.5, 1, 1, 0.5]) },
    ]);

    it('rejects non-finite input instead of storing garbage', () => {
      const bad = (points: number[]) => () =>
        encodeStrokes([{ tool: 'pen', slot: 0, width: 1, points: Float32Array.from(points) }]);
      expect(bad([NaN, 0, 0.5])).toThrow(InkCodecError);
      expect(bad([0, Infinity, 0.5])).toThrow(InkCodecError);
      expect(bad([0, 0, NaN])).toThrow(InkCodecError);
      expect(bad([0, 0])).toThrow(InkCodecError);
      expect(bad([3e8, 0, 0.5])).toThrow(InkCodecError);
      expect(() =>
        encodeStrokes([{ tool: 'pen', slot: 0, width: NaN, points: new Float32Array(3) }]),
      ).toThrow(InkCodecError);
      expect(() =>
        encodeStrokes([{ tool: 'pen', slot: 16, width: 1, points: new Float32Array(3) }]),
      ).toThrow(InkCodecError);
    });

    it('rejects truncated data', () => {
      for (let n = 1; n < good.length; n++) {
        expect(() => decodeStrokes(good.subarray(0, n))).toThrow(InkCodecError);
      }
      expect(() => decodeStrokes(new Uint8Array(0))).toThrow(InkCodecError);
    });

    it('rejects trailing bytes', () => {
      const extra = new Uint8Array(good.length + 1);
      extra.set(good);
      expect(() => decodeStrokes(extra)).toThrow(InkCodecError);
    });

    it('rejects a newer format version and unknown tools', () => {
      const newer = good.slice();
      newer[0] = INK_FORMAT_VERSION + 1;
      expect(() => decodeStrokes(newer)).toThrow(/version/);
      const tool = good.slice();
      tool[2] = 0x90; // version, count, then the tool/slot byte
      expect(() => decodeStrokes(tool)).toThrow(/tool/);
    });

    it('property: random bytes never decode into out-of-range strokes', () => {
      fc.assert(
        fc.property(fc.uint8Array({ maxLength: 64 }), (bytes) => {
          try {
            for (const s of decodeStrokes(bytes)) {
              expect(s.points.length % POINT_STRIDE).toBe(0);
              for (const v of s.points) expect(Number.isFinite(v)).toBe(true);
            }
          } catch (err) {
            expect(err).toBeInstanceOf(InkCodecError);
          }
        }),
        { numRuns: 500 },
      );
    });

    it('decodes from a view into a larger buffer at an odd offset', () => {
      const buf = new Uint8Array(good.length + 3);
      buf.set(good, 3);
      expect(decodeStrokes(buf.subarray(3))).toEqual(decodeStrokes(good));
    });
  });
});
