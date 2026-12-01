import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ReaderApp } from '@reader/reader-ui';
import { browserEnv, createWebPlatform } from '@reader/platform-web';
import { createAndroidPlatform } from './android-platform';
import { nativeBridge, nativeUpdates, readDoc } from './native';

const platform = createAndroidPlatform({
  web: createWebPlatform(browserEnv('android')),
  readDoc,
  randomId: () => crypto.randomUUID(),
  native: nativeBridge(),
  report: (e) => console.error(e),
  updates: nativeUpdates(),
});

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <ReaderApp platform={platform} />
  </StrictMode>,
);
