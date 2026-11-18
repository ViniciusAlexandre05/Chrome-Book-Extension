/**
 * Vite plugin: serves (dev) and emits (build) the reader's static runtime files, so every host
 * ships them locally (no network at runtime):
 *   ocr/    label OCR engine + model (scanned books only, lazy)
 *   pdfjs/  PDF.js WASM decoders, standard fonts, CMaps
 * Node-side code; apps add `readerAssets()` in vite.config.ts.
 */
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Plugin } from 'vite';
import { OCR_ASSET_DIR, OCR_ASSETS } from './src/ocr/assets.ts';
import { PDFJS_ASSET_DIR, PDFJS_ASSET_DIRS } from './src/pdf/pdfjs-assets.ts';

const req = createRequire(import.meta.url);

function packageDir(pkg: string): string {
  // tesseract.js-core is a dependency of tesseract.js, not of reader-ui: under pnpm it is only
  // resolvable from tesseract.js's own directory.
  const from =
    pkg === 'tesseract.js-core' ? createRequire(req.resolve('tesseract.js/package.json')) : req;
  return path.dirname(from.resolve(`${pkg}/package.json`));
}

/**
 * Files PDF.js doesn't need here: the QuickJS engine runs scripts embedded in PDFs (we never do),
 * and the no-WASM fallbacks are for browsers every target outgrew.
 */
const SKIP = /^quickjs-|_nowasm_fallback\.js$/;

/** Published path (relative to the app root) → absolute source path. */
async function collect(): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const a of Object.values(OCR_ASSETS)) {
    files.set(`${OCR_ASSET_DIR}/${a.file}`, path.join(packageDir(a.pkg), a.path));
  }
  const pdfjs = packageDir('pdfjs-dist');
  for (const dir of PDFJS_ASSET_DIRS) {
    for (const name of await readdir(path.join(pdfjs, dir))) {
      if (!SKIP.test(name))
        files.set(`${PDFJS_ASSET_DIR}/${dir}/${name}`, path.join(pdfjs, dir, name));
    }
  }
  return files;
}

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
};

export function readerAssets(): Plugin {
  const files = collect();
  return {
    name: 'reader-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = decodeURIComponent(request.url?.split('?')[0] ?? '').replace(/^\//, '');
        files
          .then(async (map) => {
            const source = map.get(url);
            if (!source) return next();
            response.setHeader(
              'Content-Type',
              TYPES[path.extname(source)] ?? 'application/octet-stream',
            );
            response.end(await readFile(source));
          })
          .catch((err: unknown) => next(err));
      });
    },
    async generateBundle() {
      for (const [fileName, source] of await files) {
        this.emitFile({ type: 'asset', fileName, source: await readFile(source) });
      }
    },
  };
}
