import type { Platform } from '@reader/core';
import { browserEnv, createWebPlatform } from '@reader/platform-web';

/** The web harness uses the standard browser platform as-is. */
export function createPlatform(): Platform {
  return createWebPlatform(browserEnv('web'));
}
