import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installOcrSelfTest, ReaderApp } from '@reader/reader-ui';
import { createPlatform } from './platform';

// `?selftest`: lets e2e check that the bundled OCR runs in this host (CSP, worker, WASM paths).
if (new URLSearchParams(location.search).has('selftest')) installOcrSelfTest();

// `viewer.html?file=<url>`: the toolbar button and PDF redirects open books this way (§13.1).
const initialUrl = new URLSearchParams(location.search).get('file');

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <ReaderApp platform={createPlatform()} initialUrl={initialUrl} />
  </StrictMode>,
);
