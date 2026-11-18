/**
 * Vite plugin: serves (dev) and emits (build) the bundled OCR files under `ocr/`, so both hosts
 * ship them locally (no CDN at runtime). Node-side code; apps import it in vite.config.ts.
 */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Plugin } from 'vite';
import { OCR_ASSET_DIR, OCR_ASSETS } from './src/ocr/assets.ts';

const req = createRequire(import.meta.url);

/** Absolute path of a file inside a package, resolved like reader-ui would import it. */
function resolveAsset(pkg: string, file: string): string {
  // tesseract.js-core is a dependency of tesseract.js, not of reader-ui: under pnpm it is only
  // resolvable from tesseract.js's own directory.
  const from =
    pkg === 'tesseract.js-core' ? createRequire(req.resolve('tesseract.js/package.json')) : req;
  return path.join(path.dirname(from.resolve(`${pkg}/package.json`)), file);
}

export function ocrAssets(): Plugin {
  const files = new Map<string, string>(
    Object.values(OCR_ASSETS).map((a) => [a.file, resolveAsset(a.pkg, a.path)] as const),
  );
  const types: Record<string, string> = {
    '.js': 'text/javascript',
    '.wasm': 'application/wasm',
    '.gz': 'application/octet-stream',
  };
  return {
    name: 'reader-ocr-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = request.url?.split('?')[0] ?? '';
        const prefix = `/${OCR_ASSET_DIR}/`;
        const source = url.startsWith(prefix) ? files.get(url.slice(prefix.length)) : undefined;
        if (!source) return next();
        readFile(source).then(
          (body) => {
            response.setHeader(
              'Content-Type',
              types[path.extname(source)] ?? 'application/octet-stream',
            );
            response.end(body);
          },
          (err: unknown) => next(err),
        );
      });
    },
    async generateBundle() {
      for (const [file, source] of files) {
        this.emitFile({
          type: 'asset',
          fileName: `${OCR_ASSET_DIR}/${file}`,
          source: await readFile(source),
        });
      }
    },
  };
}
