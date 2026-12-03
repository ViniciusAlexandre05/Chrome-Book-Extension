import type { Bundle } from '@reader/core';
import type { BundleRequest, BundleResponse } from './bundle-protocol';

/** The file isn't a `.bookdata` bundle (or is damaged). */
export class NotABundleError extends Error {}

function run(msg: BundleRequest, transfer: Transferable[] = []): Promise<BundleResponse> {
  const worker = new Worker(new URL('./bundle-worker.ts', import.meta.url), { type: 'module' });
  return new Promise<BundleResponse>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<BundleResponse>) => resolve(e.data);
    worker.onerror = (e) => reject(new Error(e.message || 'bundle worker failed'));
    worker.postMessage(msg, transfer);
  }).finally(() => worker.terminate());
}

/** A bundle as gzip-compressed `.bookdata` bytes (in a worker). */
export async function bundleToFile(bundle: Bundle): Promise<Uint8Array<ArrayBuffer>> {
  const res = await run({ type: 'encode', bundle });
  if (res.type === 'error') throw new Error(res.message);
  if (res.type !== 'encoded') throw new Error('unexpected reply');
  return new Uint8Array(res.buffer);
}

/** A `.bookdata` file's bundle (in a worker). Rejects with `NotABundleError` for other files. */
export async function bundleFromFile(bytes: Uint8Array): Promise<Bundle> {
  const buffer = bytes.slice().buffer;
  const res = await run({ type: 'decode', buffer }, [buffer]);
  if (res.type === 'error') {
    throw res.notBundle ? new NotABundleError(res.message) : new Error(res.message);
  }
  if (res.type !== 'decoded') throw new Error('unexpected reply');
  return res.bundle;
}
