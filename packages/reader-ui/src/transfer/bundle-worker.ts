/// <reference lib="webworker" />
/**
 * `.bookdata` files (T2.6.1c): JSON and gzip both ways, in a worker (CLAUDE.md: bundle
 * (de)compression never runs on the main thread; a big notebook's JSON alone can take longer
 * than a frame).
 */
import { BundleError, decodeBundle, encodeBundle } from '@reader/core';
import type { BundleRequest, BundleResponse } from './bundle-protocol';

const reply = (msg: BundleResponse, transfer: Transferable[] = []) =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

async function pipe(bytes: Uint8Array, stream: GenericTransformStream): Promise<ArrayBuffer> {
  const out = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream);
  return new Response(out).arrayBuffer();
}

self.onmessage = async (e: MessageEvent<BundleRequest>) => {
  const msg = e.data;
  try {
    if (msg.type === 'encode') {
      const json = new TextEncoder().encode(encodeBundle(msg.bundle));
      const buffer = await pipe(json, new CompressionStream('gzip'));
      reply({ type: 'encoded', buffer }, [buffer]);
    } else {
      const bytes = new Uint8Array(msg.buffer);
      // Gzip (what we write) or plain JSON (a bundle someone unpacked).
      const gz = bytes[0] === 0x1f && bytes[1] === 0x8b;
      const plain = gz ? new Uint8Array(await pipe(bytes, new DecompressionStream('gzip'))) : bytes;
      reply({ type: 'decoded', bundle: decodeBundle(new TextDecoder().decode(plain)) });
    }
  } catch (err) {
    reply({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
      notBundle: err instanceof BundleError || err instanceof TypeError,
    });
  }
};
