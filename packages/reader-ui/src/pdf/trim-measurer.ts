import type { Crop } from '@reader/core';

type Reply = { id: number; box?: Crop | null; error?: string };

/** One long-lived worker that measures page ink boxes from small bitmaps (T1.1.7). */
export class TrimMeasurer {
  private readonly worker = new Worker(new URL('./trim-worker.ts', import.meta.url), {
    type: 'module',
  });
  private next = 0;
  private readonly pending = new Map<
    number,
    { resolve: (b: Crop | null) => void; reject: (e: Error) => void }
  >();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<Reply>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.error) p.reject(new Error(e.data.error));
      else p.resolve(e.data.box ?? null);
    };
  }

  /** Measures and consumes `bitmap` (it is transferred to the worker, not copied). */
  measure(bitmap: ImageBitmap): Promise<Crop | null> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, bitmap }, [bitmap]);
    });
  }

  destroy(): void {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error('trim measurer closed'));
    this.pending.clear();
  }
}
