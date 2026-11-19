/// <reference lib="webworker" />
/** Encodes a small page bitmap as WebP for the Library (image encoding stays off the main thread). */
self.onmessage = async (e: MessageEvent<{ bitmap: ImageBitmap }>) => {
  const { bitmap } = e.data;
  const scope = self as unknown as DedicatedWorkerGlobalScope;
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bitmap, 0, 0);
    scope.postMessage({ blob: await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 }) });
  } catch (err) {
    scope.postMessage({ error: err instanceof Error ? err.message : String(err) });
  } finally {
    bitmap.close();
  }
};
