import type { IncomingShare, Platform } from '@reader/core';
import { browserEnv, createWebPlatform } from '@reader/platform-web';
import { createFakeUpdates } from './fake-updates';

declare global {
  interface Window {
    /** `?share=1` only: hands files to the app as if another app shared them (e2e). */
    __readerShare?: (files: File[], failed?: number) => Promise<void>;
  }
}

/**
 * The web harness uses the standard browser platform, plus test-only hosts: a fake updater
 * (`?updates=`) and Android-like sharing (`?share=1`), for e2e.
 */
export function createPlatform(): Platform {
  const web = createWebPlatform(browserEnv('web'));
  const params = new URLSearchParams(location.search);
  let platform: Platform = web;
  const updates = params.get('updates');
  if (updates) platform = { ...platform, updates: createFakeUpdates(updates === 'updated') };
  if (params.get('share')) {
    const listeners = new Set<(share: IncomingShare) => void>();
    window.__readerShare = async (files, failed = 0) => {
      const opened = await Promise.all(files.map((file) => web.adoptFile({ file })));
      for (const l of listeners) l({ files: opened, failed });
    };
    platform = {
      ...platform,
      onIncomingShare(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  }
  return platform;
}
