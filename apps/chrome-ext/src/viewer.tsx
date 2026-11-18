import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installOcrSelfTest, ReaderApp } from '@reader/reader-ui';
import { createPlatform } from './platform';

// `?selftest`: lets e2e check that the bundled OCR runs in this host (CSP, worker, WASM paths).
if (new URLSearchParams(location.search).has('selftest')) installOcrSelfTest();

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <ReaderApp platform={createPlatform()} />
  </StrictMode>,
);
