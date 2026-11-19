import type { RenderBackend } from '../render/render-scheduler';

/** Thumbnail width in device px (shown ~120 CSS px wide on 2× screens). */
const THUMB_WIDTH = 240;

/** Renders the first page small and encodes it (WebP) in a worker, for the Library. */
export async function makeThumbnail(backend: RenderBackend, signal: AbortSignal): Promise<Blob> {
  const bitmap = await backend.render(0, THUMB_WIDTH, signal);
  const worker = new Worker(new URL('./thumb-worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Blob>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<{ blob?: Blob; error?: string }>) =>
        e.data.blob ? resolve(e.data.blob) : reject(new Error(e.data.error ?? 'thumbnail failed'));
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage({ bitmap }, [bitmap]);
    });
  } finally {
    worker.terminate();
  }
}
