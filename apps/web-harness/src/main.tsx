import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ReaderApp } from '@reader/reader-ui';
import { createPlatform } from './platform';

// `?theme=night` (or any preset): lets e2e and the bench check every theme. Validated by core.
const theme = new URLSearchParams(location.search).get('theme');
const settings = theme ? { theme: { preset: theme } } : undefined;

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <ReaderApp platform={createPlatform()} settings={settings} />
  </StrictMode>,
);
