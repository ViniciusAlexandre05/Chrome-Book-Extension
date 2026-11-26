import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { IncomingFile, NativeBridge } from './android-platform';

/** Mirrors `ReaderNativePlugin.java`. */
interface ReaderNativePlugin {
  setKeepAwake(options: { on: boolean }): Promise<void>;
  releaseIncoming(options: { path: string }): Promise<void>;
  addListener(
    event: 'incoming',
    listener: (file: IncomingFile) => void,
  ): Promise<PluginListenerHandle>;
}

const ReaderNative = registerPlugin<ReaderNativePlugin>('ReaderNative');

export function nativeBridge(): NativeBridge {
  return {
    setKeepAwake: (on) => ReaderNative.setKeepAwake({ on }),
    onIncoming(listener) {
      const handle = ReaderNative.addListener('incoming', listener);
      return () => void handle.then((h) => h.remove());
    },
    async readIncoming(f) {
      // Served by Capacitor's local server from the app's cache: same origin, no bridge copies.
      const res = await fetch(Capacitor.convertFileSrc(`file://${f.path}`));
      if (!res.ok) throw new Error(`Couldn't read the incoming file (${res.status})`);
      return new File([await res.blob()], f.name, { type: f.mimeType });
    },
    releaseIncoming: (f) => ReaderNative.releaseIncoming({ path: f.path }),
  };
}
