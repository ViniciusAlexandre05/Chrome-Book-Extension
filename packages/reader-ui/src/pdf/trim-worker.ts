/// <reference lib="webworker" />
/**
 * Ink bounding box of a small page render (T1.1.7). Reading pixels back is per-pixel work, so it
 * runs here, never on the main thread (CLAUDE.md "Never block the main thread").
 */
import { contentBox, grayFromRgba } from '@reader/core';

interface Request {
  id: number;
  bitmap: ImageBitmap;
}

self.onmessage = (e: MessageEvent<Request>) => {
  const { id, bitmap } = e.data;
  const scope = self as unknown as DedicatedWorkerGlobalScope;
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    scope.postMessage({ id, box: contentBox(grayFromRgba(data, bitmap.width, bitmap.height)) });
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  } finally {
    bitmap.close();
  }
};
