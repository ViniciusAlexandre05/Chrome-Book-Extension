import { PlatformError, type Platform, type UrlAccess } from '@reader/core';
import { browserEnv, createWebPlatform } from '@reader/platform-web';

/** `https://example.com/*` for a URL, the unit Chrome grants host permissions in. */
function originPattern(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? `${u.origin}/*` : null;
  } catch {
    return null;
  }
}

/**
 * Extension pages are ordinary Chromium pages, so the web platform covers files, handles,
 * saving and wake lock. Added here: what Chrome lets an extension do about blocked URLs.
 */
/**
 * Reads a `file://` URL. Chrome's `fetch()` rejects the file scheme even for extensions with file
 * access; XHR is the supported way. Ranges don't apply to local files, so it's read whole.
 */
function readLocalFile(url: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url);
    xhr.responseType = 'arraybuffer';
    // file:// "responses" have status 0 on success.
    xhr.onload = () =>
      xhr.status === 0 || xhr.status === 200
        ? resolve(xhr.response as ArrayBuffer)
        : reject(new PlatformError('io', `Reading ${url} failed (${xhr.status})`));
    xhr.onerror = () => reject(new PlatformError('io', `Couldn't read ${url}`));
    xhr.send();
  });
}

function fileNameOf(url: string): string {
  const last = new URL(url).pathname.split('/').pop() ?? '';
  return decodeURIComponent(last) || 'document.pdf';
}

/** Handle keys for local files opened by URL: the URL itself is what reopens them. */
const FILE_URL_KEY = 'fileurl:';

export function createPlatform(): Platform {
  const web = createWebPlatform(browserEnv('chrome-ext'));
  /** Opened file id → the file:// URL it came from (to persist it for the Library). */
  const fileUrls = new Map<string, string>();
  return {
    ...web,

    async persistHandle(file) {
      const url = fileUrls.get(file.id);
      return url ? FILE_URL_KEY + url : web.persistHandle(file);
    },

    async restoreHandle(key, options) {
      if (!key.startsWith(FILE_URL_KEY)) return web.restoreHandle(key, options);
      try {
        return { status: 'ok', file: await this.openUrl(key.slice(FILE_URL_KEY.length)) };
      } catch (err) {
        if (err instanceof PlatformError && err.code === 'permission-denied') {
          return { status: 'needs-permission' };
        }
        return { status: 'missing' };
      }
    },

    async forgetHandle(key) {
      if (!key.startsWith(FILE_URL_KEY)) await web.forgetHandle(key);
    },

    closeFile(file) {
      fileUrls.delete(file.id);
      web.closeFile(file);
    },

    async openUrl(url) {
      if (!url.startsWith('file:')) return web.openUrl(url);
      if (!(await chrome.extension.isAllowedFileSchemeAccess())) {
        throw new PlatformError('permission-denied', 'File access is off for the extension');
      }
      const bytes = await readLocalFile(url);
      const name = fileNameOf(url);
      const file = await web.adoptFile({
        file: new File([bytes], name, { type: 'application/pdf' }),
      });
      fileUrls.set(file.id, url);
      return file;
    },

    async urlAccess(url): Promise<UrlAccess> {
      if (url.startsWith('file:')) {
        return (await chrome.extension.isAllowedFileSchemeAccess())
          ? 'unknown'
          : 'needs-file-access';
      }
      const origin = originPattern(url);
      if (!origin) return 'unknown';
      return (await chrome.permissions.contains({ origins: [origin] }))
        ? 'unknown'
        : 'needs-site-permission';
    },

    async requestUrlAccess(url) {
      const origin = originPattern(url);
      // Optional host permission (manifest): asks for this one site only, never all sites.
      return origin ? chrome.permissions.request({ origins: [origin] }) : false;
    },

    async openFileAccessSettings() {
      await chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
    },
  };
}
