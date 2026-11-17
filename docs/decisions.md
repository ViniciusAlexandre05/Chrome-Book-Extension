# Decisions

Decisions made during implementation. Newest at the bottom. Format: date · task · decision · why.

## 2026-11-16 · T1.0.1 · Toolchain versions
- **Node 26 (LTS)** via winget; `.nvmrc` = `26`. Node 26 no longer bundles corepack, so pnpm is installed with `npm i -g pnpm` and pinned through `packageManager` in `package.json` (`pnpm@12.21.0`).
- **TypeScript pinned to `~6.0`**, not 7.x. TS 7 (the native Go compiler) is "latest", but `typescript-eslint` 8.x requires `typescript <6.1` because it needs the JS compiler API. Revisit once typescript-eslint supports TS 7.
- **Vitest projects** (`test.projects`) replace the deprecated `vitest.workspace` file. An inline `scripts` project covers repo tooling at the root, so Vitest has at least one project on an empty repo.

## 2026-11-16 · T1.0.1 · Git workflow
- `main` holds an initial docs-only commit. Each task gets its own branch `t<id>-<slug>`; when a task is done it is fast-forward-merged into `main` locally (nothing is pushed). The next task branches from `main`.
- The screenshot of a textbook page in the repo root is gitignored (`/Screenshot*.png`): it shows copyrighted book content.

## 2026-11-16 · T1.0.2 · Package skeletons
- **Workspace packages export TypeScript source** (`"exports": {".": "./src/index.ts"}`), with no build step: Vite and Vitest compile them directly, and each package's `tsconfig.json` typechecks it with its own `lib`.
- **`core` gets no DOM at the compiler level**: its tsconfig uses `lib: ["ES2023"]` and `types: []`, so DOM or `chrome` usage fails typecheck. ESLint `no-restricted-imports` / `no-restricted-globals` add the package-boundary rules on top. `scripts/lint-boundaries.test.ts` runs ESLint on sample code to prove each rule fires.
- **Fixed manifest `key`** (dev ID `ocodmjingndhjgiebkokhmcijeofkigh`) for stable IndexedDB across unpacked reloads. Only the public key is stored; the private key was discarded.
- **Toolbar action** opens `viewer.html` in a new tab. It needs no extra permission; PDF interception comes in T1.1.8.
- **E2E**: Playwright projects `web-harness` (Vite dev server) and `extension` (persistent Chromium context with `--load-extension`). `pnpm e2e` builds the extension first.
- **Dev dependency `eslint-plugin-react-hooks`** (lint only, not shipped): enforces hook rules in reader-ui and the apps.

## 2026-11-16 · T1.0.3 · Platform adapter
- **New package `packages/platform-web`** (not in the original layout): the standard-web `Platform` implementation (File System Access, `<input type=file>` fallback, ranged `fetch`, Web Share, Wake Lock), shared by both browser apps so it isn't duplicated. It may import `@reader/core` only and never uses `chrome.*`. `apps/*/src/platform.ts` stay thin wrappers, and extension-only behavior is added there. reader-ui must **not** import it (lint-enforced). CLAUDE.md's layout section was updated.
- **`Platform` additions beyond the task text**, needed by T1.1.8: `openUrl` (web PDFs, `?file=`), `adoptFile` (drag-and-drop), `closeFile`, `forgetHandle`, plus `kind`. Byte ranges are `[start, end)` like `Blob.slice`; invalid ranges throw `PlatformError('range')`.
- **URL ranges**: `openUrl` sends `Range: bytes=0-0` to learn the size. If the server ignores ranges (`200`), that body is kept and reused, so it's downloaded once; this also covers `file://` fetches in the extension.
- **Persisted handles live in their own IndexedDB database (`reader-platform`)**, not in the Dexie schema: a file handle is per-device platform state that can't be synced. `Book` will store only the handle key. The store is injected (`HandleStorage`) so tests run in Node, where fake file handles can't be structured-cloned.
- **Device class** is `tablet` only when the *primary* pointer is coarse and touch exists, so touchscreen laptops stay `desktop`.
- **Wake lock** failures (page hidden, battery saver) are expected, not errors: `active` reports `false` and the lock is retried on the next `visibilitychange`.
- **Lint**: reader-ui may not call `showOpenFilePicker`/`showSaveFilePicker`/`showDirectoryPicker`, `navigator.wakeLock`, `navigator.share` or `navigator.canShare` directly. Non-null assertions are allowed in `*.test.ts` only.

## 2026-11-17 · T1.0.4 · Synthetic fixtures
- **Six fixtures** in `fixtures/synthetic/`: `right-labels`, `left-labels`, `references`, `distractors`, `exercises-duplicates`, `long-book` (exactly 1,000 pages, ~2,000 equations). Each has `<name>.expected.json`: geometry in PDF points with a **top-left origin** (the viewer's space), 0-based pages.
- **Ground truth goes beyond `{label, page, bbox}`**: label box, side, line count, which line holds the label, split vs. single-run label, chapter and section (for duplicate resolution), references with their form and `inIndex`, and typed distractors (including page numbers and heading numbers). Later golden tests can pick what they need.
- **Determinism**: seeded mulberry32 PRNG and `PDFDocument.create({ updateMetadata: false })` (no dates/producer). A test rebuilds every fixture and requires the committed bytes to match, so a stale fixture fails CI.
- **Ground truth is verified against PDF.js** (`pdfjs-dist` legacy build in Node): every label box must contain exactly `(label)` as extracted, and every reference/distractor box must contain its text. That catches coordinate bugs in the generator before they poison golden tests.
- **The long book is committed** (2.8 MB PDF + 1.1 MB JSON). It is deterministic, so it only changes when the generator does. If that churn becomes a problem, move it to generate-on-demand under a gitignored path.
- **Symbol-font math runs use real Unicode** (θ, ω, Σ, −): pdf-lib maps the Symbol font from Unicode. PDF.js extracts them as Greek, which is fine because detection relies on positions and labels only.
- **`pdfjs-dist` and `pdf-lib` are root dev dependencies** for the generator and its tests (both already on the known-dependency list). `pdfjs-dist` will also become a runtime dependency of the viewer later.
