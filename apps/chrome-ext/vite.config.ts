import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { crx } from '@crxjs/vite-plugin';
import { readerAssets } from '@reader/reader-ui/vite-reader-assets';
import manifest from './manifest.config.ts';

export default defineConfig({
  plugins: [react(), crx({ manifest }), readerAssets()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      // The viewer isn't referenced by the manifest, so it needs an explicit entry.
      input: { viewer: 'viewer.html' },
    },
  },
});
