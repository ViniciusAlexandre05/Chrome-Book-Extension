import type { OpenedFile, Platform } from '@reader/core';
import type { HashRequest, HashResponse } from './hash-protocol';

/** Bytes per chunk: big enough to amortize messaging, small enough to keep memory flat. */
const CHUNK = 4 * 1024 * 1024;

/**
 * SHA-256 of an opened file, hex. Reads ranges through the Platform and hashes in a worker; one
 * chunk in flight at a time (backpressure), and each buffer is transferred, not copied.
 * Rejects with an AbortError if `signal` fires (e.g. the book is closed).
 */
export async function hashFile(
  file: OpenedFile,
  platform: Platform,
  signal?: AbortSignal,
): Promise<string> {
  const worker = new Worker(new URL('./hash-worker.ts', import.meta.url), { type: 'module' });
  const next = () =>
    new Promise<HashResponse>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<HashResponse>) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message || 'hash worker failed'));
    });
  const send = async (msg: HashRequest, transfer: Transferable[] = []) => {
    const answer = next();
    worker.postMessage(msg, transfer);
    const res = await answer;
    if (res.type === 'error') throw new Error(res.message);
    return res;
  };
  try {
    await send({ type: 'start' });
    for (let pos = 0; pos < file.size; pos += CHUNK) {
      signal?.throwIfAborted();
      const bytes = await platform.readRange(file, pos, Math.min(file.size, pos + CHUNK));
      // Copy only if the view doesn't own its whole buffer (it must be transferable as-is).
      const buffer =
        bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
          ? (bytes.buffer as ArrayBuffer)
          : bytes.slice().buffer;
      await send({ type: 'chunk', buffer }, [buffer]);
    }
    signal?.throwIfAborted();
    const res = await send({ type: 'finish' });
    if (res.type !== 'digest') throw new Error(`unexpected hash reply ${res.type}`);
    return res.hex;
  } finally {
    worker.terminate();
  }
}
