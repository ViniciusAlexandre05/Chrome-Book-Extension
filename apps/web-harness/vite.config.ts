import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readerAssets } from '@reader/reader-ui/vite-reader-assets';

export default defineConfig({
  plugins: [react(), readerAssets()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
