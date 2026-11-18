/// <reference lib="webworker" />
/**
 * SHA-256 of a book's bytes, fed in chunks (CLAUDE.md: hashing always runs in a worker).
 * Incremental, so a 300 MB scan never has to be in memory at once.
 */
import { createSHA256, type IHasher } from 'hash-wasm';
import type { HashRequest, HashResponse } from './hash-protocol';

let hasher: IHasher | null = null;

const reply = (msg: HashResponse) =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);

self.onmessage = async (e: MessageEvent<HashRequest>) => {
  const msg = e.data;
  try {
    switch (msg.type) {
      case 'start':
        hasher = await createSHA256();
        hasher.init();
        reply({ type: 'ready' });
        break;
      case 'chunk':
        if (!hasher) throw new Error('chunk before start');
        hasher.update(new Uint8Array(msg.buffer));
        reply({ type: 'ack' });
        break;
      case 'finish':
        if (!hasher) throw new Error('finish before start');
        reply({ type: 'digest', hex: hasher.digest('hex') });
        hasher = null;
        break;
    }
  } catch (err) {
    reply({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
