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

## 2026-11-17 · T1.0.5 · Scanned books with an OCR layer are in scope
- **The user's textbook is a scan** (Craig, *Introduction to Robotics*, 3rd ed., 408 pages): one 1-bit JBIG2 image per page plus an invisible OCR text layer (render mode 3). The user chose to **support scans that already have a text layer**; we still never run OCR. PLAN.md (scope line, §3.2 step 6), CLAUDE.md and the T1.2.2/T1.2.5 acceptance were updated.
- **What the OCR layer does to labels** (chapter 2): 84 of 98 are clean, 8 garbled (`(2.43)` → `243`, `(2.44)` → `44` + `2.`), 6 missing. Positions are accurate, so text boxes can be trusted where text exists.
- **Open:** T1.2.5 asks for ≥95% label recall on the private book, but text-only detection tops out at ~94% here. Left for the user to decide (see the task).
- **Private ground truth** lives in `fixtures/private/<name>.expected.json` (gitignored with the PDF). It carries the PDF's SHA-256, the `coveredPages` whose equations are listed completely (so precision can be measured), per-label OCR quality, and notes for hand-fixed boxes. Schema: `scripts/private-fixtures/types.ts`.
- **How it was made:** `scripts/private-fixtures/draft-ground-truth.ts` finds labels as isolated ink in the right margin of the *rendered image* (so OCR-missing labels are found too), names them from OCR or the numbering sequence, and grows equation boxes from ink bands, with OCR prose lines as hard stops. Every page was then reviewed as an overlay and 5 boxes fixed by hand. Deriving boxes from pixels keeps the ground truth independent of the text-based detector it will grade.
- **`scripts/private-fixtures/private-fixtures.test.ts`** checks the ground truth against the PDF: hash, consistency, gap-free numbering, and each label's OCR claim against PDF.js's text layer. It skips when `fixtures/private/` is missing, so CI stays green.
- **Only chapter 2** for now (98 equations > the 40 required). More chapters can be added with the same tool.

## 2026-11-18 · spike · On-device OCR feasibility
- **Full-page OCR is out**, even as a background job: ~2 s/page on PC and an estimated 8–12 s/page on the Tab S6 Lite. Details and numbers: `docs/ocr-feasibility.md`.
- **Scanned books get pixel-based label detection** (ink isolated in the label column of the rendered page), which found all 98 chapter-2 labels with no false positives and needs no new dependency. Labels missing from the text layer are named from the numbering sequence, with lower confidence. To be built in T1.2.2.
- **Label-crop OCR (tesseract.js) is proposed but not adopted:** 98/98 correct at ~7 ms/label, but ~7–14 MB of WASM + language data. Waiting for the user's approval (CLAUDE.md dependency rule).

## 2026-11-18 · T1.0.6 · Benchmark harness
- **`pnpm bench` measures a production build** of the web harness (Vite `build` + `preview` on port 4174, via Vite's JS API so there's no child process to clean up on Windows). Dev-mode React would distort every number. `vite` became a root dev dependency (same version as the apps, already in the lockfile).
- **Playwright's default headless shell, not "new headless"** (`channel: 'chromium'`): the headless shell runs rAF at 60 fps, while new headless delivered ~1 fps on this machine, which would make frame budgets meaningless.
- **Budgets are strict both ways:** a scenario that runs without a budget fails, a budgeted metric that isn't reported (or is NaN) fails, and every §10.2 row is already in `budgets.json` as a *pending* scenario that turns into a check when its task adds it. Extra reported metrics are kept as info, for trends.
- **`frameCount ≥ 50`** in the placeholder budget: the first run once sampled only 19 frames (cold start), so a stalled sampler must fail instead of passing on too few samples.
- **reader-ui sets `performance.mark('app-ready')`** on mount, the first custom mark the bench reads.

## 2026-11-18 · T1.0.7 · Design tokens & settings model
- **`resolveSettings(global, folder?, book?)` takes `unknown` levels** and validates them against the defaults' shape: wrong types and unknown keys (e.g. from a newer version's bundle) are ignored so the less specific level shows through, numbers are clamped to their range, enums/colors/times are checked, arrays (ink presets) replace as a whole, and the shortcut map merges per key. A bad stored record can never break reading. The result is a fresh object, never the defaults by reference.
- **Themes carry more than the §10.1 table:** UI background/surface/text/muted/border/accent/on-accent/focus, 4 ink and 4 highlighter colors, and 6 marker colors. Tests hold every preset to: no pure white/black, page and UI text ≥ 7:1 (WCAG AAA), muted text ≥ 4.5:1, ink and markers ≥ 3:1 on their background.
- **Marker colors are theme slots (0–5)**, like ink, so markers recolor with the theme. §10.3's "marker color set" is covered by the theme for now; choosing a custom set is left to the settings screen (T1.7.1).
- **Dark schedule:** "schedule by time" (§10.3) is `theme.darkSchedule` (default off, 20:00–07:00) using `darkPreset`. Following the system overrides it.
- **Custom theme** = 4 base colors (page background, page text, UI background, accent); the rest comes from Paper or Night depending on the UI background's luminance.
- **Color lint is a small script** (`scripts/check-color-tokens.ts`, run by `pnpm lint`), not stylelint: no new dependency. It catches hex and functional colors in reader-ui `.ts/.tsx/.css` outside `styles/tokens.css`; named colors (`red`) are not caught. A line can opt out with a `color-token-ok` comment. A test also checks that tokens.css's first-paint values equal core's Paper preset.
- **Until storage exists (T1.1.1)** `ReaderApp` takes a `settings` prop (the global level). The web harness maps `?theme=<preset>` to it, which the e2e uses to check every preset.

## 2026-11-18 · repo · GitHub remote
- The user asked for a GitHub repository: created **private** `ViniciusAlexandre05/Chrome-Book-Extension` and pushed `main` (history checked first: no private PDFs or screenshots were ever committed). Visibility can be changed by the user. Task branches are still merged locally; `main` is pushed when the user asks.
- `README.md` added for people landing on the repo (status, features, setup, layout, copyright note). No license chosen yet: that's the user's call.

## 2026-11-18 · T1.1.1 · Storage layer v1
- **`Book.id` is a UUID, not the SHA-256** (PLAN §3.1 said `bookId = SHA-256`). CLAUDE.md requires a UUID `id` on every record, and the hash arrives seconds after open (background worker) while records must be keyed at once. `fingerprint` and `sha256` are indexed fields used to recognize a book; T1.1.2 reconciles them. PLAN §3.1/§7 updated.
- **Positions are `page + pageOffset` (fraction of the page height) + zoom**, not `scrollY`: a pixel offset is meaningless after a zoom or layout change, or on another device. Applies to `Book.lastPosition`, `Marker`, `ReturnPoint` and workspace panes. PLAN §7 updated.
- **`Marker.colorSlot`** (0–5, theme slot) instead of a color, like ink (T1.0.7).
- **Records gained fields the spec implied:** `Book.fileSize/fingerprint/sha256/handleKey/lastPosition`, `EquationIndex.indexVersion/indexedPages` (the progressive indexer resumes), `Workspace.focusedPane`. Settings are stored as `{scope, scopeId, values}` with `scopeId = ''` for global, so `[scope+scopeId]` can be a unique index.
- **Tombstones are filtered in memory** (IndexedDB can't index booleans). Tables with one row per key (`pageInk [bookId+page]`, per-book index/return point/workspace, settings level, note per label) **upsert and revive their tombstone** inside one transaction, so a unique index can never be tripped by a quick re-save or a previous delete.
- **`touch()` keeps `updatedAt` strictly increasing** even if the clock stalls or goes backwards, so last-write-wins merging (T1.7.5) always ranks a later edit as newer.
- **Migration pattern:** `SCHEMA` is an append-only list; `new ReaderDB(name, { upToVersion })` declares an older schema so tests can write old-shape rows and reopen at the current version (`migrations.test.ts`). An inline snapshot freezes version 1's stores.
- **`dexie` 4.4.7** (≈ 30 KB gzipped, actively maintained, on the known list) as a storage dependency; **`fake-indexeddb` 6.2.8** for tests, loaded as a Vitest setup file because Dexie captures the IndexedDB globals at import.

## 2026-11-18 · T1.2.0 · Label OCR for scanned books
- **The user approved label-crop OCR** and asked to keep the repo private. New runtime dependencies in reader-ui: **`tesseract.js` 7.0.0** (Apache-2.0, released 2025-12) and **`@tesseract.js-data/eng` 1.0.0** (the model). Its install script (a donation banner) stays blocked.
- **Shipped assets (~6 MB, under `ocr/`):** the worker (111 KB), the SIMD + LSTM engine only (89 KB glue + 2.9 MB WASM; every Chrome since 91 and Android WebView has WASM SIMD, so the other builds would be ~10 MB of dead weight), and the `best_int` English model (3 MB gzipped, vs 11 MB for the larger one). A Vite plugin (`reader-ui/vite-ocr-assets.ts`) serves them in dev and emits them in builds of both apps. Loaded lazily, so readers of digital PDFs never fetch them.
- **MV3:** `workerBlobURL: false` (extension pages forbid `blob:` workers) and `cacheMethod: 'none'` (the model is local; caching would copy 3 MB into IndexedDB). No CSP change was needed: `'wasm-unsafe-eval'` was already there. E2E proves it runs in the extension with no console errors and no requests leaving the page's origin.
- **Images go to OCR as binary PGM** built by core (`encodePgm`): Leptonica decodes it natively, so the same bytes work in Node tests and in browsers, without a canvas or an image codec.
- **OCR charset is `()0123456789.`** in single-line mode; that's what makes it reliable. Labels with letters (`(4.3a)`, `(A.1)`) can't be read by OCR; they rely on the text layer or the sequence.
- **Naming rules (`nameLabels`):** clean text-layer labels (with parentheses) are anchors. OCR readings must contain a parenthesis and fit between their anchors; a restored dot (`(243)` → `2.43`) must fit or the blob is dropped. A reading that is clearly not a label (`(1981)`, a heading `4.2`) is never named. Unread blobs, or label-shaped but out-of-order readings, get the next number in sequence (confidence 0.6) only if it stays below the next anchor. When the anchors themselves go backwards, the numbering restarts (exercises, §3.4), and fitting one side is enough.
- **Crops:** blobs are found at 2 px/pt (the viewer's render scale) and the crop is upscaled ×2 to 4 px/pt for OCR, which read every label correctly. Bitmaps must be rendered without theme `pageColors` (dark ink on a light page).
- **Not wired into the viewer yet:** the indexer (T1.2.2/T1.2.5) will call it. T1.2.5's ≥95% recall target now applies to all labels.

## 2026-11-18 · T1.1.2 · Book open pipeline
- **Page painting runs in PDF.js 6's renderer worker** (`GlobalWorkerOptions.rendererSrc` = `pdf.renderer.min.mjs`): the main thread only blits the finished bitmap (~2 ms). Profiling a cold open showed a 55 ms main-thread task until this was on.
- **Themes no longer use PDF.js `pageColors`** (changes CLAUDE.md's rule and PLAN §10.1, both updated). Two findings from PDF.js 6.5's source: (1) `pageColors` makes `createRenderTask` fall back to painting on the main thread, and (2) it is no longer "free" recoloring while drawing: it is an SVG high-contrast filter run over the whole finished canvas, posterized to 6 levels, that also recolors images. Instead, pages render in their own colors and **the GPU applies a luma→(text…page color) color matrix** (`core/theme/page-recolor.ts`, one `feColorMatrix`) when a bitmap is drawn. Same mapping as `pageColors` without the posterization; cached bitmaps are theme-independent, so **a theme switch only redraws** (no re-render, no cache invalidation). Scans are recolored too (with `pageColors` in older PDF.js they stayed white in Night). Color figures get theme-tinted; the per-book "Original colors" switch covers color-heavy books.
- **Ranged loading:** a `PDFDataRangeTransport` over `Platform.readRange`, 256 KB chunks, `disableAutoFetch` + `disableStream`. Opening the 1,000-page book over HTTP never downloads it whole (e2e checks no un-ranged request).
- **PDF.js is lazy-loaded** on first open (444 KB chunk), keeping the start screen small. Its data files (WASM decoders, standard fonts, CMaps) are served from `pdfjs/` by the asset plugin, renamed `vite-reader-assets.ts` (it also serves `ocr/`). The QuickJS engine (scripts embedded in PDFs) and the no-WASM fallbacks are not shipped.
- **Identity:** the fingerprint finds the stored `Book`; reopening updates `lastOpenedAt`/file name, and a changed size or page count (same fingerprint, edited file) clears the stored hash and page sizes. SHA-256 runs 1.5 s after open in a worker (**`hash-wasm` pinned to 4.12.0**: 4.13.0 was released 11 days ago, under the two-week rule), reading 4 MB chunks with one in flight and transferring buffers.
- **Page sizes:** the first page is measured before showing anything; the rest are measured in the background (yielding every 25 pages) and stored once complete, so warm opens skip it. Unknown sizes are filled with the first size for layout.
- **Interim view:** until T1.1.3/T1.1.4, `BookView` shows the title and page 1, rendered to a staging canvas then an `ImageBitmap` (outside the render cache for now; T1.1.4 adds the cache). Hosts pass `?file=<url>` as `initialUrl`; the app marks `first-page-rendered` and `book-settled` for the bench.
- **Bench:** `open-cold` 423 ms and `open-warm` 361 ms to the first page (budget 1 s), 0 long tasks. The bench and e2e serve fixture PDFs from a fake origin through Playwright routes that honour `Range` (`e2e/serve-pdf.ts`).
- **The private scanned book (JBIG2) renders**: an e2e test opens it when `fixtures/private/` exists (~0.7 s to the first page).

## 2026-11-18 · T1.1.8a · Open the current tab's PDF from the toolbar
- **Split out of T1.1.8 and done first** because the user asked for exactly this flow ("open the PDF and click the extension"). The rest of T1.1.8 (DNR redirect, per-site opt-out, drag-and-drop, Library) stays queued.
- **The reader opens in a new tab, next to the PDF tab, which stays open.** `activeTab` gives the extension read access to the clicked tab's site only while that tab stays on it; navigating the same tab to the viewer would drop the grant before the viewer reads the file.
- **Permissions** (CLAUDE.md requires approval for new ones; the user approved `file:///*`): `activeTab` (no install warning), `host_permissions: ["file:///*"]` (needed with the "Allow access to file URLs" toggle for local PDFs; no install warning), and `optional_host_permissions: ["<all_urls>"]`, used only to ask for **one site at a time** from a button when that site blocks cross-origin reads. No broad host access is ever granted at install.
- **New Platform methods:** `urlAccess(url)` (why a URL couldn't be read: `needs-file-access`, `needs-site-permission`, `ok`, `unknown`), `requestUrlAccess(url)` and `openFileAccessSettings()`. The web platform answers "unknown"/no-op. reader-ui shows an `AccessCard` with the one action that helps.
- **Local files are read with XHR, whole:** Chrome's `fetch()` rejects `file:` URLs even with file access, and local file URLs have no ranges. The bytes become a `File` and go through the same path as a picked file. Big local scans therefore sit in memory once; the File System Access route (Open file…, Library) stays ranged.
- **The toolbar passes any http(s)/file tab URL**, not only `*.pdf`: many PDF URLs have no extension (arXiv, download endpoints). A non-PDF page ends on the start screen with a calm error and "Open file…".

## 2026-11-18 · T1.1.3 · Virtualized layout
- **Layout math is in `core/layout/page-layout.ts`** (continuous vertical; other modes in T1.7.2): typed-array offsets, binary-search `visibleRange`, `positionAt`/`scrollTopFor` with zoom-independent positions (`page + pageOffset`, the same shape stored in `Book.lastPosition` and markers), `scrollTopForZoom` for pointer-anchored zoom (T1.1.5), and fit-width/fit-page zooms. Fit-width uses the **most common page width**, so one fold-out plate doesn't shrink every page. A fast-check property test compares `visibleRange` with a brute-force scan.
- **`PageScroller` is an imperative class** owned by a ref in `BookView`; React creates/destroys it and passes theme changes. Scroll events schedule at most one update per animation frame; slots for visible ±1 pages are created/removed directly in the DOM, positioned with `transform` and `contain: strict`, and show a page-colored blank until their bitmap arrives. Theme changes redraw existing bitmaps through the new filter.
- **Rendering is behind a `PageSource` interface.** T1.1.3 ships a minimal one (2 concurrent renders in request order, visible pages first, cancelled when a page scrolls away, bitmaps closed on release). T1.1.4 replaces it with the priority scheduler, LRU pixel-budget cache and two-stage rendering.
- **`fast-check` 4.10.2** added to core's dev dependencies (on the known list); 4.10.3 was released the same day, so the two-week rule picked 4.10.2.
