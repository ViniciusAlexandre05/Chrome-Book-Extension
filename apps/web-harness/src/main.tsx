import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ReaderApp } from '@reader/reader-ui';

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <ReaderApp />
  </StrictMode>,
);
