import type { Platform } from '@reader/core';
import { browserEnv, createWebPlatform } from '@reader/platform-web';

/**
 * Extension pages are ordinary Chromium pages, so the web platform covers files, handles,
 * saving and wake lock. Extension-only behaviour (file:// access detection, the PDF.js worker
 * URL via chrome.runtime.getURL) is added here as those tasks land (T1.1.2, T1.1.8).
 */
export function createPlatform(): Platform {
  return createWebPlatform(browserEnv('chrome-ext'));
}
