import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ocrAssets } from '@reader/reader-ui/vite-ocr-assets';

export default defineConfig({
  plugins: [react(), ocrAssets()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
