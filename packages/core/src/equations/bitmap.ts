/**
 * Plain-data bitmaps for label detection on scans. No canvas or ImageData here: workers hand
 * us pixel arrays, and Node tests use the same code.
 */

/** 8-bit grayscale, row-major, 0 = black. */
export interface GrayBitmap {
  width: number;
  height: number;
  data: Uint8Array;
}

/** RGBA (as from `getImageData`) → luminance. Alpha is composited over white. */
export function grayFromRgba(rgba: ArrayLike<number>, width: number, height: number): GrayBitmap {
  const n = width * height;
  if (rgba.length < n * 4) throw new RangeError(`RGBA buffer too small for ${width}×${height}`);
  const data = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4] ?? 255;
    const g = rgba[i * 4 + 1] ?? 255;
    const b = rgba[i * 4 + 2] ?? 255;
    const a = (rgba[i * 4 + 3] ?? 255) / 255;
    // Rec. 601 luma in integer math; transparent pixels read as paper.
    const y = (r * 299 + g * 587 + b * 114) / 1000;
    data[i] = Math.round(y * a + 255 * (1 - a));
  }
  return { width, height, data };
}

/** Pixel rectangle `[x0, y0, x1, y1)`, end-exclusive. */
export type PixelRect = [x0: number, y0: number, x1: number, y1: number];

/** Copies a region, clamped to the bitmap; pixels outside it are padded white. */
export function cropGray(src: GrayBitmap, rect: PixelRect): GrayBitmap {
  const [x0, y0, x1, y1] = rect.map(Math.round) as PixelRect;
  const width = Math.max(0, x1 - x0);
  const height = Math.max(0, y1 - y0);
  const data = new Uint8Array(width * height).fill(255);
  for (let y = 0; y < height; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= src.height) continue;
    for (let x = 0; x < width; x++) {
      const sx = x0 + x;
      if (sx < 0 || sx >= src.width) continue;
      data[y * width + x] = src.data[sy * src.width + sx] ?? 255;
    }
  }
  return { width, height, data };
}

/** Integer upscale (nearest neighbour). OCR reads small labels better at ≥ 4 px per point. */
export function upscaleGray(src: GrayBitmap, factor: number): GrayBitmap {
  if (!Number.isInteger(factor) || factor < 1) throw new RangeError(`bad factor ${factor}`);
  if (factor === 1) return src;
  const width = src.width * factor;
  const height = src.height * factor;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / factor) * src.width;
    for (let x = 0; x < width; x++)
      data[y * width + x] = src.data[row + Math.floor(x / factor)] ?? 255;
  }
  return { width, height, data };
}

/**
 * Binary PGM (P5). The OCR engine (Leptonica) decodes it natively, so the same bytes work in the
 * browser and in Node, with no image codec on our side.
 */
export function encodePgm(img: GrayBitmap): Uint8Array {
  if (img.data.length !== img.width * img.height) throw new RangeError('size mismatch');
  // ASCII header, encoded by hand: core's lib has no TextEncoder (no DOM/Node types).
  const text = `P5\n${img.width} ${img.height}\n255\n`;
  const header = Uint8Array.from(text, (c) => c.charCodeAt(0));
  const out = new Uint8Array(header.length + img.data.length);
  out.set(header);
  out.set(img.data, header.length);
  return out;
}
