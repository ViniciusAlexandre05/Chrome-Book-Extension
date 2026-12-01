import type { Platform } from '@reader/core';
import { browserEnv, createWebPlatform } from '@reader/platform-web';
import { createFakeUpdates } from './fake-updates';

/** The web harness uses the standard browser platform, plus a fake updater for e2e. */
export function createPlatform(): Platform {
  const web = createWebPlatform(browserEnv('web'));
  const updates = new URLSearchParams(location.search).get('updates');
  return updates ? { ...web, updates: createFakeUpdates(updates === 'updated') } : web;
}
