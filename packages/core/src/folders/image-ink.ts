import type { PageSize } from '../model/records.ts';

/**
 * Ink on a folder image (§9.1, T2.5.6) lives in its own page space: the image scaled to this
 * width (an A4 page's, in points), whatever its pixel size. Pen widths are in points, so a stroke
 * looks the same on a 4,000 px photo as on a notebook page.
 */
export const IMAGE_INK_WIDTH = 595;

/** Ink units per image pixel (0 for an image with no width). */
export function imageInkScale(naturalWidth: number): number {
  return naturalWidth > 0 ? IMAGE_INK_WIDTH / naturalWidth : 0;
}

/** The image's ink page size. */
export function imageInkSize(nat: { width: number; height: number }): PageSize {
  return [IMAGE_INK_WIDTH, nat.height * imageInkScale(nat.width)];
}
