import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ReaderApp } from '@reader/reader-ui';
import { browserEnv, createWebPlatform } from '@reader/platform-web';
import { createAndroidPlatform } from './android-platform';
import { opfsBookStore, type OpfsDirectory } from './book-store';
import { nativeBridge } from './native';

// App data is private to the app, but ask anyway so the WebView never evicts stored books.
void navigator.storage.persist?.().catch(() => false);

const platform = createAndroidPlatform({
  web: createWebPlatform(browserEnv('android')),
  store: opfsBookStore(
    async () => (await navigator.storage.getDirectory()) as unknown as OpfsDirectory,
    () => crypto.randomUUID(),
  ),
  native: nativeBridge(),
  report: (e) => console.error(e),
});

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <ReaderApp platform={platform} />
  </StrictMode>,
);
