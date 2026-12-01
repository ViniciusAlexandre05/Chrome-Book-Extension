import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installOcrSelfTest, ReaderApp } from '@reader/reader-ui';
import { createPlatform } from './platform';

// `?selftest`: lets e2e check that the bundled OCR runs in this host (CSP, worker, WASM paths).
if (new URLSearchParams(location.search).has('selftest')) installOcrSelfTest();

// `?theme=night` (or any preset): lets e2e and the bench check every theme. `?motion=fast`:
// Fast mode, for the bench's motion comparison. Validated by core.
const params = new URLSearchParams(location.search);
const theme = params.get('theme');
const motion = params.get('motion');
const settings =
  theme || motion
    ? {
        ...(theme ? { theme: { preset: theme } } : {}),
        ...(motion ? { ui: { motion } } : {}),
      }
    : undefined;
// `?file=<url>` opens a PDF at start, like the extension's viewer.html (§13.1).
const initialUrl = new URLSearchParams(location.search).get('file');

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <ReaderApp platform={createPlatform()} settings={settings} initialUrl={initialUrl} />
  </StrictMode>,
);
