import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readerAssets } from '@reader/reader-ui/vite-reader-assets';

// Capacitor copies dist/ into the APK and serves it from https://localhost.
export default defineConfig({
  plugins: [react(), readerAssets()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5174, strictPort: true },
});
