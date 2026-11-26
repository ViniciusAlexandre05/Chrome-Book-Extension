import { POINT_STRIDE, type InkStroke, type InkTool } from './stroke.ts';

/**
 * Binary ink encoding (§5.1): about 5 bytes per point instead of ~40 in JSON.
 *
 * Layout, little-endian:
 *   u8 version · varint strokeCount · strokes…
 *   stroke: u8 (tool << 4 | slot) · u16 width (1/100 pt) · varint pointCount
 *           · per point: i16 dx, i16 dy in 1/10 pt from the previous point (the first from 0, 0),
 *             or i16 ESCAPE followed by i32 x, i32 y absolute when a delta doesn't fit
 *           · pointCount × u8 pressure (0–255)
 * Pressure goes in its own run after the coordinates so the per-point record stays fixed-size.
 * The stroke header is 4 bytes, so short strokes (a minus sign: 2 points) cost more per point.
 */
export const INK_FORMAT_VERSION = 1;
/** Coordinate grid, in page points. */
export const QUANTUM = 0.1;
/** Largest decode error of a pressure value. */
export const PRESSURE_ERROR = 1 / 510;
/** Coordinates beyond this many points from the page origin are refused (Float32 precision). */
export const MAX_COORD = 100_000;

// Divide by 10 rather than multiply by 0.1: exact for every grid value.
const QUANTA_PER_POINT = 10;
const ESCAPE = -32768;
const MAX_DELTA = 32767;
const WIDTH_SCALE = 100;
const MAX_WIDTH_UNITS = 0xffff;
/** Fewest bytes a point can take: one plain delta pair and its pressure. */
const MIN_POINT_BYTES = 5;
const TOOLS: readonly InkTool[] = ['pen', 'highlighter'];
/** Slots share a byte with the tool. The palette has 4 ink slots (theme/presets.ts). */
export const MAX_SLOT = 15;
/** Extra bytes an escaped point takes over a plain one. */
const ESCAPE_EXTRA = 6;

export class InkCodecError extends Error {
  override name = 'InkCodecError';
}

function quantize(v: number): number {
  if (!Number.isFinite(v) || Math.abs(v) > MAX_COORD) {
    throw new InkCodecError(`ink coordinate out of range: ${v}`);
  }
  return Math.round(v * QUANTA_PER_POINT);
}

function varintSize(n: number): number {
  let size = 1;
  while (n >= 0x80) {
    n = Math.floor(n / 0x80);
    size++;
  }
  return size;
}

interface Prepared {
  tool: number;
  slot: number;
  width: number;
  q: Int32Array;
  pressure: Uint8Array;
  escapes: number;
}

function prepare(s: InkStroke): Prepared {
  const tool = TOOLS.indexOf(s.tool);
  if (tool < 0) throw new InkCodecError(`unknown ink tool: ${String(s.tool)}`);
  if (!Number.isInteger(s.slot) || s.slot < 0 || s.slot > MAX_SLOT) {
    throw new InkCodecError(`ink slot out of range: ${s.slot}`);
  }
  if (!Number.isFinite(s.width)) throw new InkCodecError(`ink width not finite: ${s.width}`);
  if (s.points.length % POINT_STRIDE !== 0) {
    throw new InkCodecError(
      `stroke points must be [x, y, pressure] triples, got ${s.points.length}`,
    );
  }
  const n = s.points.length / POINT_STRIDE;
  const q = new Int32Array(n * 2);
  const pressure = new Uint8Array(n);
  let escapes = 0;
  let px = 0;
  let py = 0;
  for (let i = 0; i < n; i++) {
    const x = quantize(s.points[i * POINT_STRIDE] ?? NaN);
    const y = quantize(s.points[i * POINT_STRIDE + 1] ?? NaN);
    const p = s.points[i * POINT_STRIDE + 2] ?? NaN;
    if (!Number.isFinite(p)) throw new InkCodecError(`ink pressure not finite: ${p}`);
    q[i * 2] = x;
    q[i * 2 + 1] = y;
    pressure[i] = Math.round(Math.min(1, Math.max(0, p)) * 255);
    if (Math.abs(x - px) > MAX_DELTA || Math.abs(y - py) > MAX_DELTA) escapes++;
    px = x;
    py = y;
  }
  const width = Math.round(Math.min(MAX_WIDTH_UNITS, Math.max(0, s.width * WIDTH_SCALE)));
  return { tool, slot: s.slot, width, q, pressure, escapes };
}

/** Encodes one page's strokes. Throws `InkCodecError` on values it can't store faithfully. */
export function encodeStrokes(strokes: readonly InkStroke[]): Uint8Array {
  const prepared = strokes.map(prepare);
  let size = 1 + varintSize(prepared.length);
  for (const p of prepared) {
    const n = p.pressure.length;
    size += 3 + varintSize(n) + n * MIN_POINT_BYTES + p.escapes * ESCAPE_EXTRA;
  }
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let o = 0;
  const varint = (n: number) => {
    while (n >= 0x80) {
      out[o++] = (n % 0x80) | 0x80;
      n = Math.floor(n / 0x80);
    }
    out[o++] = n;
  };
  out[o++] = INK_FORMAT_VERSION;
  varint(prepared.length);
  for (const p of prepared) {
    const n = p.pressure.length;
    out[o++] = (p.tool << 4) | p.slot;
    view.setUint16(o, p.width, true);
    o += 2;
    varint(n);
    let px = 0;
    let py = 0;
    for (let i = 0; i < n; i++) {
      const x = p.q[i * 2] ?? 0;
      const y = p.q[i * 2 + 1] ?? 0;
      const dx = x - px;
      const dy = y - py;
      if (Math.abs(dx) > MAX_DELTA || Math.abs(dy) > MAX_DELTA) {
        view.setInt16(o, ESCAPE, true);
        view.setInt32(o + 2, x, true);
        view.setInt32(o + 6, y, true);
        o += 10;
      } else {
        view.setInt16(o, dx, true);
        view.setInt16(o + 2, dy, true);
        o += 4;
      }
      px = x;
      py = y;
    }
    out.set(p.pressure, o);
    o += n;
  }
  return out;
}

/** Decodes `encodeStrokes` output. Throws `InkCodecError` on corrupt, truncated or newer data. */
export function decodeStrokes(bytes: Uint8Array): InkStroke[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length;
  let o = 0;
  const need = (k: number) => {
    if (o + k > end) throw new InkCodecError('ink data is truncated');
  };
  const varint = () => {
    let n = 0;
    let scale = 1;
    for (let i = 0; i < 5; i++) {
      need(1);
      const b = bytes[o++] ?? 0;
      n += (b & 0x7f) * scale;
      if (b < 0x80) return n;
      scale *= 0x80;
    }
    throw new InkCodecError('ink data has a malformed count');
  };
  need(1);
  const version = bytes[o++];
  if (version !== INK_FORMAT_VERSION) {
    throw new InkCodecError(`unsupported ink format version: ${version}`);
  }
  const count = varint();
  // Every stroke takes at least 4 bytes: don't allocate for counts the data can't hold.
  if (count * 4 > end - o) throw new InkCodecError('ink data is truncated');
  const strokes: InkStroke[] = [];
  for (let s = 0; s < count; s++) {
    need(3);
    const head = bytes[o] ?? 0;
    const tool = TOOLS[head >> 4];
    if (!tool) throw new InkCodecError(`unknown ink tool code: ${head >> 4}`);
    const slot = head & MAX_SLOT;
    const width = view.getUint16(o + 1, true) / WIDTH_SCALE;
    o += 3;
    const n = varint();
    if (n * MIN_POINT_BYTES > end - o) throw new InkCodecError('ink data is truncated');
    const points = new Float32Array(n * POINT_STRIDE);
    let x = 0;
    let y = 0;
    for (let i = 0; i < n; i++) {
      need(4);
      const dx = view.getInt16(o, true);
      if (dx === ESCAPE) {
        need(10);
        x = view.getInt32(o + 2, true);
        y = view.getInt32(o + 6, true);
        o += 10;
      } else {
        x += dx;
        y += view.getInt16(o + 2, true);
        o += 4;
      }
      points[i * POINT_STRIDE] = x / QUANTA_PER_POINT;
      points[i * POINT_STRIDE + 1] = y / QUANTA_PER_POINT;
    }
    need(n);
    for (let i = 0; i < n; i++) points[i * POINT_STRIDE + 2] = (bytes[o + i] ?? 0) / 255;
    o += n;
    strokes.push({ tool, slot, width, points });
  }
  if (o !== end) throw new InkCodecError('ink data has trailing bytes');
  return strokes;
}
