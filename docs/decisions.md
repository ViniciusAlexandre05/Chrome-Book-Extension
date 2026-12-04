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

## 2026-11-18 · T1.1.4 · Render scheduler & cache
- **Declarative scheduling:** each frame the scroller computes the wanted renders with `core/render/planRenders` (visible → two pages ahead in the scroll direction → one behind → marker/Return pages at low res) and hands the list to `RenderScheduler.setWanted`, which aborts running renders no longer wanted, queues the missing ones, and runs two at a time in order. Slots don't own bitmaps: they draw the best cached one (exact, else the smallest larger, else the largest smaller as a preview), so the canvas keeps its own copy and the cache may evict freely.
- **Cache:** `core/render/BudgetCache` (LRU via Map order, sizes in pixels, pinned keys never evicted). Wanted renders are pinned; on-screen canvases are reported as external usage against the same budget (CLAUDE.md "every canvas and bitmap goes through the render cache"). Evicted bitmaps are `close()`d; a page with no cached bitmap left gets PDF.js `page.cleanup()`.
- **New setting `memory.renderCacheMB`** (0 = automatic: 150 MB desktop, 60 MB tablet, per §4). T1.1.4 says the budget comes "from settings" but the settings model had no field for it; added as a validated 0–2048 integer.
- **Two-stage rendering:** scroll speed is smoothed (one Page Down isn't a fling); above ~1.5 px/ms the wanted widths drop to 0.5×, and 120 ms after the last scroll event an idle pass asks for full quality. Widths are DPR-capped at 2, pixel-capped at 16 MP, and quantized to 16 px so tiny layout changes reuse bitmaps. _(Superseded 2026-11-27: full quality is the exact device width; see "Pixel-exact page display".)_
- **Tiles at high zoom moved to T1.1.5:** with fit-width only, a page never exceeds the 16 MP cap; tiles become necessary with custom zoom, which T1.1.5 adds.
- **Frame budgets of one 60 Hz frame are 17.5 ms, not 16.7:** rAF deltas sit at 16.67 ms ± ~0.1 ms of vsync jitter, so a 16.7 ms p95 failed with zero dropped frames; 17.5 still fails any dropped frame (~33 ms). Changed in `bench/budgets.json` for every such budget.

## 2026-11-18 · T1.1.5a · Position restore, page box, keyboard
- **T1.1.5 split** into a (position, page box, keyboard, `g`), b (zoom modes, Ctrl+wheel/pinch, tiles) and c (outline sidebar).
- **Saving the place:** the scroller reports positions (debounced 300 ms) to a `PositionSaver` that writes `Book.lastPosition` 1 s after the reader stops, only when it changed. On `pagehide`, tab hidden and close it flushes.
- **Write-ahead journal in `localStorage`:** the e2e "immediate reload" case showed the async IndexedDB write started in `pagehide` doesn't land. So on hide/close the position is also written synchronously to `localStorage` (`reader.position.<bookId>`); a successful IndexedDB save clears it, and an entry found on open means that save never landed, so it wins and is persisted. Only this tiny, per-device value goes there; IndexedDB stays the source of truth. Invalid or unavailable storage is ignored.
- **The "current page"** is the page under a point 25% down the viewport (what the reader is looking at, not a sliver at the top edge). The page box is updated imperatively when it changes, never per frame; Enter clamps to the book, Esc restores.
- **Keyboard scrolling is native** on the focused page list (arrows, PgUp/PgDn, Space, Home/End): no custom handler to keep fast. Shortcuts are listed in `reader-ui/shortcuts.ts` until the registry (T1.7.4); `g` focuses the page box and never fires while typing.
- **The `scripts` Vitest project has a 30 s test timeout:** the lint-boundary test's first case warms up a TypeScript program and took > 5 s under the full parallel run.

## 2026-11-18 · T1.1.5b · Zoom
- **Zoom is CSS px per point; 100% = printed size at 96 dpi** (`core/layout/zoom.ts`), clamped to 25–800%, with the usual preset steps. Modes: fit width, fit page, custom. The `page.zoom` setting picks the opening mode; "remembered" reopens at the book's last zoom (stored in `lastPosition.zoom`).
- **Ctrl+wheel and trackpad pinch** (Chrome reports pinch as Ctrl+wheel) are prevented from zooming the browser UI and coalesced to one relayout per frame. The vertical anchor reuses `scrollTopForZoom`, the horizontal one `scrollLeftForZoom`, so the point under the pointer stays put (e2e checks within 3 px). Touch pinch uses two-pointer distance; `touch-action: pan-x pan-y` keeps native one-finger scrolling.
- **During a zoom gesture pages show stretched bitmaps** (the cheap stage) and render sharp 120 ms after it settles, like fast scrolling. Relayout is a typed-array pass (well under 1 ms for 1,000 pages), so per-frame zooming stays within budget.
- **Tiles, simplified to one detail render per visible page:** when a page's full render is capped below its ideal resolution (16 MP cap), the visible part plus a 96 px margin is rendered at the ideal resolution as a clipped render (`RenderClip`, PDF.js `transform` offset) and drawn as an overlay canvas. Clips snap to a 256 px grid so small pans reuse the cached render. A tile grid is unnecessary: the overlay never exceeds the viewport's size, which is far below 16 MP.
- **Shortcuts** `Ctrl+=`/`Ctrl++` (zoom in), `Ctrl+-` (zoom out), `Ctrl+0` (fit width) are listed in `shortcuts.ts`.

## 2026-11-18 · T1.1.5c · Outline sidebar
- **Fixtures gained outlines** (generator version 2): `BookWriter.outlineEntry()` writes a real `/Outlines` tree with `/XYZ` destinations via pdf-lib's low-level API; the ground truth has an `outline` list, checked against PDF.js (`getOutline`, `getPageIndex`). long-book has 25 chapters with 2 sections each (sections collapsed, `Count` negative). Only long-book's bytes changed.
- **Destinations → positions in core** (`layout/destination.ts`): XYZ/FitH/FitBH/FitR use their top coordinate relative to the page's view box (so cropped pages work), with 8 pt of room above; whole-page fits and bad coordinates go to the page top.
- **Lazy everywhere:** the outline loads when the sidebar first opens, entries resolve their page only when clicked, and sub-levels render only when expanded, so big outlines cost nothing at open.
- **Sidebar shell** follows §13.2; only the Contents tab exists until Equations/Notes/Markers land. Outline jumps will count as jumps for Return once jump history exists (T1.4.2).

## 2026-11-19 · T1.1.6a · Settings store
- **`SettingsStore`** (reader-ui) owns the global level and the open book's level, plus override levels (the harness's `?theme=`, never saved), resolves them with core and notifies React through `useSyncExternalStore` (re-renders only on change, never per frame). `resolveSettings` gained trailing override levels; `mergePatch`/`unsetPath` in core edit stored levels without validating, so values a newer version wrote are kept.
- **Load before render:** the app renders nothing until the global level is read (a few ms), so a dark theme never flashes light; opening a book loads its level before its first frame.
- **Saving:** changes apply at once, save after 500 ms, and flush on `pagehide`/hide/close and when switching books. Like the reading position, every change is first journaled synchronously in `localStorage` (`reader.settings.<scope>.<id>`), cleared once IndexedDB has it; an entry found on load wins and is persisted.
- **Time-based settings** (dark schedule, warm filter schedule) re-evaluate once a minute; following the system theme listens to `prefers-color-scheme` changes.

## 2026-11-19 · T1.1.6b · Appearance menu and comfort overlays
- **Appearance popover** in the book bar: the four presets (swatches show each preset's own page colors, from core data), "Original colors for this book" (book level), warm filter 0–50% with its evening schedule, extra dim 0–80%, follow-system and the evening dark schedule (global level). Every control previews live; Esc and outside clicks close it and focus returns to its button.
- **Overlays** are two fixed, pointer-transparent layers (warm: amber with `mix-blend-mode: multiply`; dim: black). When off they are `display: none`, so a full-screen blend layer never costs compositing for readers who don't use it.
- **Bug found by the new e2e:** the page filter is one shared SVG element whose `url(#…)` never changes; only its matrix does. BookView redrew pages when the filter *string* changed, so live theme switches recolored the UI but not the pages. Redraws are now keyed on the matrix.
- **Bench:** `theme-switch` measures from choosing Night to the pages redrawn: 2.8 ms (no re-render needed, see T1.1.2). `scroll-1000-night` holds the scroll budgets with the recolor filter on every page draw. "Progressive cache invalidation" from the task text is moot: cached bitmaps are theme-independent.
- **The harness's `?theme=` is an override level**, so with it present the Appearance menu can't change the theme; benches and tests that exercise the menu don't pass it.

## 2026-11-19 · T1.1.7a · Auto trim margins
- **Measured from pixels, not text positions:** PLAN §10.1 suggested the text positions we extract, but scans' OCR layers are noisy and figures have no text; a ~160 px render (PDF.js renderer worker, own colors) scanned in a dedicated worker (`trim-worker.ts`, OffscreenCanvas) sees exactly what's printed. A row/column needs ≥ 2 inked pixels (and ≥ 0.4% of its length) so scan specks don't count.
- **One crop per page parity** (books mirror margins), from the **10th/90th percentile** of the measured boxes plus 1.5% padding, so a cover, a full-bleed plate or a blank page can't cancel the crop for the whole book; no crop until a side has 3 samples or if the result is degenerate.
- **Background job** (`auto-trim.ts`): outward from the current page, 16 ms pause per page so visible renders win; crops apply after 8 new pages and are re-applied only when an edge moves more than 0.5% (no layout jitter). Positions are relative to the displayed (cropped) page, so turning trim on/off keeps the reader on the same page.
- **`Book.contentBoxes`** (page → box or null) is an optional, non-indexed field: older records simply lack it, so no Dexie version bump or migration was needed (only indexed fields are schema).
- **Layout:** the layout uses the cropped sizes (fit width therefore zooms in); each slot clips a "sheet" holding the whole page, shifted by the crop, so whole-page renders, the cache and high-zoom detail renders work unchanged.
- **Setting:** "Trim margins (this book)" in the Appearance menu writes `page.trimMargins` at the book level. Manual trim (dragging the edges) is T1.1.7b.

## 2026-11-19 · T1.1.7b · Manual trim
- **One crop for every page** (`page.manualCrop`, `[x0, y0, x1, y1]` fractions), as the task says; validated in core (clamped to the page, at least 20% each way, malformed values ignored). Choosing it sets `trimMargins: 'manual'` at the book level.
- **The editor shows the page whole at fit-page** while it's open, then restores the previous zoom and position: the e2e found that on a fit-width page taller than the window, the side handles (at mid-height) and the top or bottom edge were off screen. The view switch happens synchronously before the editor mounts, because it measures the page position on mount (child effects run before the parent's).
- **Dragging moves DOM nodes directly** (refs, pointer capture); React only mounts/unmounts the editor. Each edge is a focusable button the arrow keys nudge by 0.5% (keyboard access); Enter/Done saves, Esc/Cancel discards.

## 2026-11-19 · T1.1.8b · Library and drag-and-drop
- **Library = the start screen:** up to 50 recent books (bounded, so not virtualized) with thumbnail, title, "p. X of N" and when last opened. Thumbnails are the first page at 240 px, rendered by PDF.js and **encoded to WebP in a worker**, made once per book 2 s after open, stored as `Book.thumbnail` (optional, non-indexed; core types it structurally since it has no DOM). They're shown through the same theme filter as pages.
- **Reopening** uses the book's saved handle key: File System Access handles (picker, and drops: `getAsFileSystemHandle()` must be called during the drop event), web URLs, and — new — **`file://` URLs opened in the extension**, which the Chrome platform persists as a `fileurl:` key (no handle exists for XHR-read files). The Library click is the user gesture Chrome needs to re-grant file permission. If there's no handle, permission is refused or the file is gone, a calm message offers "Choose … again"; picking the same file reconnects to the same book by fingerprint, with its position and notes.
- **"Library" button** in the book bar closes the book (flushing its settings and position) and returns to the start screen.
- **Drag-and-drop** works anywhere, on the start screen and over an open book (replacing it), with a full-window drop overlay.
- **Still open in T1.1.8:** redirecting PDF navigations with `declarativeNetRequest` (+ per-site opt-out) needs `declarativeNetRequest` and broad host permissions, which CLAUDE.md requires the user to approve.

## 2026-11-19 · T1.1.8 · No automatic PDF redirect (user decision)
- The user chose **not** to add `declarativeNetRequest` + host access to all sites (needed to redirect PDF links into the reader automatically), to avoid the "Read and change all your data on all websites" install warning. PDFs open through the toolbar button (`activeTab`), drag-and-drop, "Open file…" and the Library. PLAN §13.1 updated; T1.1.8 is closed with T1.1.8a/b.
- Permissions stay: `activeTab`, `host_permissions: ["file:///*"]`, `optional_host_permissions: ["<all_urls>"]` (asked one site at a time, only when a site blocks reading its PDF). `storage`/`unlimitedStorage` aren't needed: the reader uses IndexedDB and localStorage, which extension pages have without them; revisit if quota becomes an issue with large books.

## 2026-11-19 · T1.2.1 · Line builder
- **`core/equations/lines.ts`:** `textRuns` converts PDF.js items to top-left runs (whitespace-only items dropped, internal whitespace collapsed, rotated/mirrored text skipped: labels are always horizontal). `buildLines` groups runs whose baselines are within **0.3 × font height** of the group's *median* baseline (one superscript can't drag a line), joins runs in x order with a space only above 0.2 em (OCR word pieces and split labels like `(` `4.43` `)` join without one), and starts a new **segment** above 1.8 em, so an equation and its label are separate segments of one line.
- **Goldens run on real PDF.js output** (`scripts/equations/lines-golden.test.ts`; core may not import PDF.js): synthetic labels must match their ground-truth box within 1.5 pt and sit on their side of the line; references must appear as text; on the private scan every OCR-clean label is checked by segment center, because OCR text boxes sit up to ~10 pt off the ink the ground truth was measured from.

## 2026-11-19 · T1.2.2 · Label detector and style learner
- **`core/equations/labels.ts`:** text block per page from the most common edges of long lines; candidates are end segments of a line inside the outer 25% of the block (segments are already split at wide gaps, so an end segment is "set apart"), either **clean** (`(4.43)`, `(A.1)`, `(4.3a)`, `(4.3.2)`) or **garbled** (digits, maybe a dot or one parenthesis: what OCR layers leave).
- **Style** (side, label column, numbering depth) is learned once there are ≥ 8 clean labels (the spec's "about 20 pages" expressed as evidence, not page count); off-side and off-depth clean candidates are dropped, and garbled ones must sit within 12 pt of the learned column. Without a style yet, only clean candidates count.
- **The label column is relative to each page's text-block edge**, not an absolute x: on the private scan, odd and even pages are shifted differently, and an absolute column missed a garbled label 12 pt off.
- **Naming** goes through `nameLabels` with a new `garbled` evidence kind (confidence 0.8): parentheses not required (the OCR layer drops them), dot restored after the chapter, accepted only when it fits the numbering, never sequence-guessed (a text reading isn't proof of a label). This rejects page numbers and years that land in the label column.

## 2026-11-19 · T1.2.3 · Equation boxes (text and ink)
- **From text** (`equationBox`): grow from the label's line while the next line isn't prose, isn't another label's line and is within 1.2 line heights. Prose = a line whose non-label text starts at the text block's left margin (display math is indented or centered; short prose lines like "where" count too). Every synthetic equation lands within 4 pt of the ground truth.
- **Scans need ink** (`inkEquationBox`): an OCR layer has junk or no text for math, so text boxes reached only 26/92 IoU ≥ 0.8 on the private chapter. The ink version (port of the ground-truth drafting tool) grows through bands of ink left of the label column, with prose rows from the OCR layer (reliable for prose) as hard stops, and drops edge specks: 92/98 boxes IoU ≥ 0.8 (94%), above T1.2.5's 90%. Caveat: that ground truth was drafted with the same algorithm before a page-by-page review (5 boxes hand-fixed), so this mostly proves the port is faithful; more chapters/books will test it for real.
- The indexer (T1.2.5) uses text boxes for digital books and ink boxes for scans (it already renders scanned pages for label blobs).

## 2026-11-19 · T1.2.4 · Reference parser
- **`core/equations/references.ts`:** one regex, longest forms first (Eq./Eqs./Equation with optional ranges/lists → range → "and" → single), run per line segment. Parenthesized forms are skipped when the text before them (earlier segments of the line included) ends in Fig./Figure, Section, Table, Chapter, Example, Exercise, page or p.; label definitions on the page are never references. `linkable` keeps only spans whose label is in the index (§3.3).
- **Spans:** one clickable span per label (`(3.6) and (3.7)` → two); a single `Eq. 3.6` is one span over the whole phrase (bigger target).
- **No word boundary before "Eq."**: justified lines squeeze spaces until PDF.js runs join ("followingEq. (3.1)"); a capital E not preceded by another capital is distinctive enough.
- **x within runs is estimated:** PDF.js 6 merges a line into one text item and gives no per-glyph positions (no option to stop it). Segments now record their runs' pieces (`Segment.pieces`), and `charX` weights characters by typical advance widths. Boxes land within 6 pt in x (worst case 5.5 pt on 20+ pt targets) and 4 pt in y; the UI pads hotspots a little.
- **Fixture fix (generator):** the exercises case drew "(3.2) and (3.4)" as two separate references while the references case records the same text as one "and" reference (the §3.3 form). The generator now records it as one; `exercises-duplicates` was regenerated.

## 2026-11-19 · T1.2.5a · Progressive indexer (digital books)
- **Split:** T1.2.5a digital books; T1.2.5b scanned books (image + OCR path, private golden).
- **Where the work runs:** PDF.js parses text in its own worker; the main thread only forwards each page's text items to **our indexer worker** (`indexer/index-worker.ts`), which holds a core `BookIndex` and does all detection (lines, labels + style, equation boxes, references). Measured: 0 long tasks while indexing.
- **Progressive:** pages are read outward from the reader's page; the first snapshot (20 pages around it) is saved and published at once — `index-nearby` 192 ms after the first page on screen for p. 500 of the 1,000-page book — then every 25 pages and at the end. A jump of more than 10 pages re-centres the queue. The indexer starts only after the first page is on screen and is destroyed with the book.
- **Snapshots re-derive labels over all pages so far** (style and numbering are book-wide); fine in the worker even at 1,000 pages.
- **Storage:** `EquationIndex` gained optional `references` (page, labels, one span per label) for hotspots (T1.2.6); not indexed, no migration. A stored index with the current `INDEX_VERSION` and every page indexed is used as is on reopen (§3.5 "one-time"); an older version or a partial index is rebuilt from scratch, progressively.

## 2026-11-19 · T1.2.5b · Indexing scanned books
- **A book is treated as scanned** when most of 3 sample pages (around the reader's page) paint an image under invisible text (text rendering mode 3: how OCR layers are stored). Then every page goes through the scan path; digital books never render for indexing.
- **Scan path per page:** PDF.js renders the page at 2 px/pt (its renderer worker); the bitmap is transferred to the indexer worker, which finds label blobs (`prepareScanPage`: text block from the OCR layer, label side from the clean text labels so far, ink boxes, the text-layer reading at each blob) and asks the client to OCR only the crops without a clean reading; the client owns the OCR engine (lazy, created on the first crop) and returns the texts; the page then joins the index. One page in flight at a time keeps memory flat.
- **Naming on scans** is `nameLabels` over all blobs in reading order with every kind of evidence: clean text, our OCR, garbled text, then the numbering sequence. Equation boxes are the ink boxes (`inkEquationBox`); references still come from the text layer (reliable for prose).
- **`INDEX_VERSION` 2:** indexes built by T1.2.5a (text only) are rebuilt.
- **Acceptance (private chapter):** recall 98/98, boxes 92/98 IoU ≥ 0.8, 0 false positives, 14 OCR runs (`scripts/private-fixtures/index-pipeline.test.ts`, same core functions as the worker). The T1.2.5 open question is resolved by measuring recall over all labels.
- **The label side is cached in the worker** (re-learned for the first 40 pages, then every 20): recomputing it from all pages for every page would be quadratic on a 400-page scan.

## 2026-11-19 · T1.2.6 · Links, Equations tab, Ctrl+E
- **Hotspots** are real `<a>` elements in a layer per visible page (inside the page "sheet", so crop and zoom apply), positioned in percent of the page so zooming never rebuilds them; rebuilt only when an index snapshot arrives. Only labels present in the index become links (§3.3). They're slightly padded (reference x positions are estimated, T1.2.4) and invisible until hovered or focused; keyboard users can tab to them.
- **Until equation windows exist (T1.3.2)** a link click and Shift+Enter in the palette jump to the equation (a little above it); T1.3 turns them into the hover preview / pinned window.
- **Duplicate labels (§3.4):** `resolveLabel` takes the definition closest before the reference's page (same chapter or exercise section), else the nearest after.
- **Equations tab:** `searchLabels` (exact match first, then prefix matches in label order; ignores parentheses and an "Eq." prefix) over a virtualized list (`VirtualList`: fixed rows, re-renders only when the first visible row changes).
- **Ctrl+E** is registered in `shortcuts.ts` and prevented from reaching the browser.

## 2026-11-19 · T1.3.1 · Equation crops and the hover preview
- **Crops are clipped renders of the whole page** (`cropRequest`: the equation box + 4 pt, at 1.5 CSS px/pt × DPR ≤ 2, i.e. ~3× on 2× screens), so they live in the same budgeted cache as pages and are theme-independent: "cached per label and theme" (task text) needs no per-theme copies, the theme filter is applied when drawn.
- **Scheduler channels:** the scroller's per-frame `setWanted` would drop anyone else's requests, so the scheduler gained `setExtra(owner, renders)` (merged by priority, pinned like the rest) and `exact()` for cache lookups. Owners so far: `popup` (visible priority) and `prefetch`.
- **Prefetch (§10.2):** crops of equations referenced on the pages around the reader (±1) are requested at priority 4 whenever the page or the index changes, so a preview is usually drawn from cache: 2–6 ms from the end of the hover delay to visible in `bench eq-popup`.
- **Hover preview** (the minimal part of T1.3.2 needed to measure the budget): after `equations.hoverDelayMs` (default 300) over a link, a preview shows the crop and "(label) · p. N" below the link (above if there's no room), kept inside the window; moving onto it keeps it open. React state changes once per hover, never per frame.
- **Link layers are only rebuilt when a page's links change** (index snapshots arrive every 25 pages): rebuilding them replaced anchors under the pointer mid-hover (found by the e2e).

## T1.3.2 Window manager (2026-11-19)
- **Click pins, "Go to" jumps.** The interim behavior of T1.2.6 (a reference click jumped to the equation) is replaced as §13.2 specifies: a click on a link, on its hover preview, or Shift+Enter in the palette opens a floating window; jumping moved to the window's "Go to" button. Pinning never moves the reader.
- **State machine in core** (`core/windows/window-stack.ts`): pin (raises an already-open equation; over `equations.maxPinnedWindows`, default 6, the oldest closes), raise, close, closeTopmost (Esc), moveTo/resizeTo clamped so the title bar stays reachable (min 180×90), clampAll on window resize, restore (drops malformed/duplicate entries, renumbers z). One window per equation definition (`label@page`); `EquationWindowState` gained an optional `page` (additive, no schema change).
- **Drag/resize are imperative** (pointer capture, `transform`/size on the DOM node); the stack is updated once on pointerup.
- **Persistence:** every change is written synchronously to a localStorage journal (`reader.windows.<bookId>`) and saved to the book's `Workspace` record (layout '1', one pdf pane with the reading position) after 400 ms or on pagehide/hidden; a journal entry found on open is newer than IndexedDB, as for the reading position.
- **Layering:** windows live in one fixed `.eq-windows` layer at `--z-window`, ordered by their own z inside it (so z can grow without passing the palette); the hover preview sits one above.

## T1.3.3 Crop adjust, overrides, manual add (2026-11-23)
- **Overrides are laid over the index, never written into it** (`core/equations/overrides.ts` `applyOverrides`): one per (label, page), so a duplicate label elsewhere in the book is untouched. An override with no matching entry is a manually added equation. Applied to every snapshot, so they survive re-indexing (index version bumps or a wiped cache) by construction; manual labels become links too, since links use the merged entries.
- **Storage:** `equationOverrides.saveCrop` upserts by (book, label, page), reviving a tombstone; "Reset" tombstones it (`removeCrop`). No schema change (the `[bookId+label]` index already exists).
- **Adjust UI:** inside the pinned window ("Adjust"): the crop plus 36×24 pt of page around it, a box with four edge handles (pointer drag, or arrow keys, 1 pt / Shift 5 pt), Save / Reset / Cancel; Esc cancels adjusting without closing the window. The window grows (and slides back on screen) to fit.
- **Manual add entry point:** "Add equation manually…" at the top of the Equations tab: a full-screen overlay where the wheel still scrolls the book; drag a box, type the label (`parseLabelInput` accepts `3.6`, `(3.6)`, a missing paren; rejects anything else with an inline message). The new equation opens as a window.

## T1.3.4 Text notes (2026-11-23)
- **Autosave with a draft journal** (`reader-ui/book/note-saver.ts`): each keystroke writes the unsaved drafts of the book to localStorage (`reader.notes.<bookId>`) synchronously, then saves to IndexedDB after a 500 ms pause, on blur, when the window closes (field unmount), and on pagehide/hidden. A draft leaves the journal only if the saved text is still the latest; drafts found on open are shown and saved again. A failed save keeps the draft and shows a calm message.
- **The note field is uncontrolled**: typing never re-renders the window. It stops key events from reaching the book's shortcuts (except Esc, which closes the topmost window as everywhere).
- **One note per label** (the `EquationNote` model): a label defined twice in the book (exercises, appendices) shares its note. Rare enough to leave as specified; revisit if it confuses.
- **Notes tab:** non-empty notes, by label (book order, `compareLabels`) or last edited; a click opens the equation's window.

## T1.4.1 Pane manager (2026-11-23)
- **Layout names:** `'2h'` = two panes side by side (split horizontally along the reading line), `'2v'` = stacked. Toolbar buttons are labelled in words ("Two panes side by side", "Two panes stacked"), so the codes never reach the UI.
- **One scheduler, several scrollers:** `RenderScheduler.setWanted(wanted, owner)` and `setExternalPixels(px, owner)` are now per owner (`pane-<n>`), merged by priority and summed against the one pixel budget; a closed pane releases its renders and canvas pixels. The render cache and the PDF document are shared by every pane (§4).
- **`PaneSet`** (`reader-ui/viewer/pane-set.ts`) keeps one view per pane container; new panes open at the focused pane's place and zoom; book-wide state (theme filter, trim, links, page sizes) is broadcast and replayed to panes opened later. `DocumentView` is the generic pane interface (§2); `PdfView` (the page scroller) is the v1 kind.
- **Focus:** navigation (page box, go to, outline, palette, equation "Go to", zoom, trim editor) acts on the focused pane, highlighted by an accent inset outline when there are several. The book's saved reading position is the focused pane's. Closing the focused pane (fewer panes) moves focus to the last surviving one.
- **Dividers** are grid tracks dragged imperatively (the panes follow through their ResizeObservers, one commit on release); arrow keys move a focused divider by 2%. No pane gets under 160 px.
- **Bench:** `scroll-split-2` budgets long tasks from the start of the two-pane scrolling. The layout switch itself is reported as `switchFrameMs` (~55 ms): in headless Chrome the first frame of the new layout is rasterized on a software GPU, and Playwright's click waits for it inside the input task, which the long-task API then reports although no script runs (a Chrome trace shows the click's script at 9 ms and an empty remainder; an in-page `click()` gives the same 55 ms frame and no long task). Worth re-checking on real hardware in the tablet check (T1.6).
- **Layout is per session for now;** saving it with the workspace is T1.4.4.

## T1.4.2 Jump history & Return (2026-11-24)
- **Model** (`core/navigation/history.ts`): back/forward lists per pane (50 deep) plus a `flipped` flag. ↩ Return goes back, and right after a Return goes forward instead, so it flips between two places until the next jump (§6). Alt+← / Alt+→ are plain browser-like back/forward; Alt+→ clears the flip.
- **The place you leave is stored as you left it**, so flipping returns to exactly where you were reading at each end, not to where the jump first landed.
- **Jumps:** typed page numbers, contents entries, equation Go to (window, palette Enter, Equations tab); markers join in T1.4.3. Scrolling, zooming and following nothing else is recorded. Going to (nearly) the same place (same page, < 5% of a page) records nothing.
- **Zoom:** a place keeps its zoom; it's re-applied (as a custom zoom) only when it differs by > 1%, so fit-width stays fit-width for ordinary returns.
- **Not persisted** yet: history is per session (the ReturnPoint record and pre-rendering come with markers, T1.4.3).

## T1.4.3 Markers (2026-11-24)
- **Marker bar** under the toolbar: ↩ Return (moved here from the toolbar), one chip per marker in its theme marker color (`--color-marker-1…6` via a `--marker-color` variable, never a color), and "+ Marker". It is always shown for now; the `markers.bar: 'auto-hide'` setting takes effect with focus mode (T1.7).
- **New markers:** auto name `p. N`, the least used color slot, end of the bar; place, scroll offset and zoom of the focused pane. Markers still being saved count when choosing color and order (two quick Alt+M got the same color otherwise).
- **Alt+1…9** jump to the first nine chips; a marker jump is a jump (↩ Return comes back). Its zoom is re-applied only if it differs.
- **Sidebar:** rename (inline, Enter/blur saves, Esc cancels), recolor (six swatches, a radio group), reorder by drag or ↑/↓ buttons (keyboard), delete (tombstone).
- **Pre-rendering (§10.2):** every marker page and the focused pane's Return targets are passed to the scroller as `bookmarkedPages` (priority 3, low res), so a jump draws at once: `marker-jump` usable in 12–17 ms, sharp in ~190 ms.
- **Writes that survive an immediate unload:** a read-then-write IndexedDB transaction started right before a reload is aborted between its two requests, so a marker delete (and rename, recolor, crop fix) could be lost (an e2e test found it). Repositories gained `putKnown(record, changes)` / `deleteKnown(record)`, which write a record the UI already holds in one request; markers and crop overrides use them (the crop override records are now kept in memory; writes per equation are serialized so a quick second save can't duplicate a row). Last write wins, as before.
- **ReturnPoint** isn't persisted yet: jump history stays per session.

## T1.4.4 Workspace restore (2026-11-24)
- **One saver for the whole workspace** (`reader-ui/book/use-workspace.ts`, was `use-equation-windows.ts`): split layout, each pane's place, focused pane, divider positions and the pinned windows, journaled synchronously (`reader.workspace.<bookId>`; the old windows-only journal is still read once) and saved to the book's `Workspace` record 400 ms after a change and on pagehide/hidden. Pane places change by scrolling, so the pagehide save always runs.
- **`Workspace.split`** (divider fractions) is a new optional field: additive, no index change, so no Dexie version bump; older records restore with centered dividers.
- **Restore** (`core/panes/workspace.ts` `restorePanes`) repairs whatever was saved: unknown layout → one pane, missing/broken pane places → the first good one or the book's last position, pages clamped to the book, focus and dividers clamped.
- **Saving waits for the restore to be applied**: otherwise an early save (React StrictMode's remount did it in dev) writes the default single pane over the saved workspace.
- **Zoom on restore follows the book's opening-zoom setting**: with "fit width" (the default) panes reopen in fit width (identical in the same window size); with "remembered", each pane's saved zoom comes back.

## T1.5.1 Ink codec (2026-11-26)
- **Decoded stroke shape** (`core/ink/stroke.ts`): `{tool, slot, width, points}` with points as one flat `Float32Array` of `[x, y, pressure]` in page points. A page can hold thousands of strokes; typed arrays keep them compact and cheap for the GC. T1.5.2 adds the bounding box and index around it.
- **Byte layout, version 1**, little-endian:
  - Page: `u8 version · varint strokeCount`.
  - Stroke header: `u8 (tool << 4 | slot) · u16 width in 1/100 pt · varint pointCount`.
  - Coordinates: `i16 dx, i16 dy` in 1/10 pt for each point. When a delta doesn't fit, `i16 -32768` is followed by `i32 x, i32 y` absolute.
  - Pressure: one run of `u8` values (0–255) after the coordinates.
- **DataView, not a raw `Int16Array`**: the record is a `Uint8Array` (as `PageInk.strokes` already declares), so 16-bit values can sit at odd offsets and the byte order must be fixed. The values are still Int16 deltas.
- **Slots share a byte with the tool**: 0–15 fit, and the palette has 4. That keeps the stroke header at 4 bytes.
- **Cost:**
  - 5 bytes per point plus 4 per stroke. A synthetic page of handwriting comes to 5.27 bytes per point.
  - Tests check ≤ 6 on simplified, letter-sized strokes.
  - A page made only of 2-point dashes would cost 7 bytes per point. The overhead is all stroke headers, which a smaller header can't usefully shrink.
- **Errors:**
  - `InkCodecError` is thrown on values the format can't store faithfully: non-finite numbers, coordinates beyond ±100,000 pt (the limit of Float32 precision), slots out of range, unknown tools.
  - It is also thrown on truncated data, trailing bytes, or a newer version. Corrupt input is never decoded into garbage.
  - Counts are checked against the remaining bytes before allocating.
  - Width and pressure are clamped, not refused.
- **RDP** (`simplifyStroke`, tolerance 0.3 pt) uses an explicit stack, so a 200k-point stroke can't overflow the call stack. Kept points keep their pressure, and pressure isn't itself a simplification dimension. On the synthetic handwriting it keeps 18% of the points.

## T1.5.2 Stroke model & editing (2026-11-26)
- **`PageInkModel`** (`core/ink/page-ink.ts`) holds one page's strokes in draw order. Each stroke gets an in-memory id, which is not stored and orders the strokes, plus a bbox that includes half the stroke width. The model also owns a uniform grid and the page's undo/redo.
- **Grid** (`core/ink/grid.ts`): 32 pt cells. A stroke is listed in every cell its bbox touches, and the eraser checks only the cells around its path.
- **Eraser:**
  - It hits along the segment from the previous pointer position to the current one, so a fast drag can't skip over a stroke.
  - A hit means a stroke is within the eraser radius plus half the stroke width.
  - One drag (`beginErase()` … `end()`) is a single undo step.
- **Undo/redo:**
  - Depth is 100 per page. Strokes loaded from storage are the starting point and can't be undone.
  - Undoing an erase puts the strokes back at their old place in the draw order.
  - Each change reports `redraw`: false means "just draw on top", true means the dry layer must be redrawn (§5.2).
- **`revision`** increments on every edit, undo and redo, for dirty tracking and debounced saves.

## v2 started before the v1 gate (2026-11-26)
- **The user asked to focus on the Android version now.** That is the user's latest instruction, so it overrides CLAUDE.md's rule to wait for the v1 stable gate.
- **v1 work still open:** T1.5.3–T1.5.4 (ink input and rendering) and Phase 1.7. Ink comes back as part of the Android work, where the S Pen needs it (2.3).
- **v2 order:**
  1. 2.1, the shell: an installable APK.
  2. 2.2, tablet essentials: pinch zoom, touch-sized controls.
  3. Ink with the S Pen: T1.5.3, T1.5.4 and 2.3.
  4. Folders, notebooks and transfer.

## T2.1.1 Android shell (2026-11-26)
- **Capacitor 8.6.3** (`@capacitor/core` ~10 KB gzipped at runtime; `@capacitor/android` is native-only, `@capacitor/cli` is dev-only). It is the planned stack (CLAUDE.md layout).
  - It compiles with **Java 21**, and Gradle runs on whatever JDK `JAVA_HOME` points to. `scripts/gradle.ts` takes `READER_JDK`.
  - compileSdk/targetSdk 36, minSdk 24.
- **Superseded by T2.1.2:** the first version copied every book into app storage (OPFS). The user rejected that because books can exceed 100 MB, so books are now read in place. See below.
- **`Platform.onIncomingFile`** is new and optional (only Android implements it). ReaderApp opens what it delivers, like a drop.
- **Keep screen on:** the WebView has no Wake Lock API, so it uses `FLAG_KEEP_SCREEN_ON` with a lock count.
- **The device class is always `tablet`** on Android.
- **The viewport disables browser zoom** (`user-scalable=no`): pinch zoom will be the reader's own (2.2), so pages re-render sharp instead of being scaled up blurry.
- **INTERNET permission is kept** only for opening a PDF from a link, which CLAUDE.md allows. Books, pages and OCR never use the network.

## T2.1.2 Books read in place + first device run (2026-11-26)
- **No copies (user's request: books over 100 MB would waste storage).**
  - The app opens PDFs with the system picker (`ACTION_OPEN_DOCUMENT`) and keeps a **persistable read permission** on the user's own file.
  - The Library key is `android-doc:<content uri>`. On restart, `stat` checks the file is still there and readable. Moved, deleted or revoked → "choose it again".
  - Measured on the tablet: the app's own storage stayed at about 1.9 MB with a 1000-page book open.
- **Range reads without the plugin bridge:**
  - `MainActivity` installs a `BridgeWebViewClient` subclass that serves `https://localhost/_reader_doc_?uri=…`.
  - `DocRangeHandler` opens the document's file descriptor and answers `206` with `Content-Range`. `readDoc` checks the status and the byte count.
  - Only documents the app already has access to can be read: the content resolver enforces it.
- **The WebView applies the Range header itself** (found on the device, WebView 157). It skips to the range start in the stream we return, so the handler must return the stream from byte 0, capped at the range end. Seeking in the handler as well made every read that didn't start at 0 fail. Capacitor's own local server relies on the same behavior.
- **The URI must stay byte-identical:** permissions are granted on the encoded form (`document%3A123`), and a decoded `:` gets a 403.
- **"Open with" / share** read the sender's URI in place too. Senders that allow lasting access are kept in the Library. Others, such as mail attachments, open for this session only (`persist` → false, the Library shows "choose it again").
- **Edge to edge (Android 15):** `MainActivity` pads the content view by the system-bar and cutout insets, so the toolbar no longer sits under the status bar.
- **Device run** on a Galaxy Tab S6 Lite (SM-P625, Android 15, WebView 157), with synthetic fixtures only:
  - Open via the picker, reopen from the Library after a force-stop (no picker), "Open with" a second PDF: all work.
  - Equation indexing of the 1000-page book finished in the background (2000 labels).
  - Six fast flings: frame time median 16.7 ms, p95 50 ms, 29 of 179 frames over 33 ms. No main-thread long tasks; JS heap 13 MB. The jank is in raster/upload, to work on in 2.2.
  - Equation references don't react to a tap: the PC preview is hover-only. Tablet tap behavior is part of 2.2.

## T2.2.1 Equations by touch (2026-11-26)
- **On a tablet, every "open this equation" path opens a bottom sheet** (§13.3): reference tap, Notes list, palette "open window". One sheet at a time; its **Pin** makes the floating window a click makes on PC.
  - Gestures: swipe the bar down to close, up to expand (92% of the height); Esc closes.
  - Only `transform` moves during the drag, and it snaps back with the 80 ms transition (0 with reduce-motion).
- **The equation is enlarged to the sheet's width**, up to 2.5×, because page-size math is small at arm's length.
  - `CropCanvas` takes a `zoom` and renders more device pixels instead of stretching.
  - `cropRequest` takes an optional DPR cap: enlarged crops may use 4× (`MAX_ZOOMED_CROP_DPR`) while pages stay at 2×. Crops are small: a 400 × 60 pt equation at 6 px/pt is ~3.5 MB.
- **Hover previews listen to pointer events and ignore `pointerType: touch`.** A tap fires compatibility hover events, which opened the preview next to the sheet. A hovering S Pen (`pen`) still previews.
- **Finger targets:** under `(pointer: coarse)` a reference link gets an invisible ~44 px tall hit area.
- **Bug found on the device (also in v1):** opening a book over an open one (drop, "Open with"), or jumping and then pressing Library at once, saved the old book at page 1 (once at page 855).
  - Cause: React detaches a view before its effects clean up. The final position flush then read `scrollTop` 0, and a 0-width fit-width relayout had shrunk the zoom.
  - Fix: `PageScroller` remembers its position while attached and returns it once detached, and it ignores 0 × 0 resizes.
  - `BookView` is now keyed by book, so a new book never inherits the old one's view state.

## T2.2.2 Touch toolbar (2026-11-26)
- **CSS only, under `(pointer: coarse)`**: the same React tree serves PC and tablet. Controls are at least 40 px, and Return and the marker chips at least 44 px.
- **The zoom −/+ buttons are hidden on touch**: pinch zooms, and the zoom menu stays.
- **The equation count is hidden on narrow touch screens (< 900 px):** it is the least useful item in the bar while reading.
- **The marker bar sits at the bottom on touch** (`order` in the flex column), within thumb reach (§13.3). A floating bar over the pages wasn't needed: the bottom row costs ~50 px and never covers text.
- **The title is a single line with an ellipsis on every device**, so it never wraps the toolbar.

## Toolbar review (2026-11-26, user request: "comfortable, easy to use, elegant")
- **Quiet controls:** no border around every control. Buttons are flat until hovered (7% text tint) or pressed (12%). Toggled-on buttons get an accent tint with accent text instead of a solid accent fill.
- **One height for everything** (`--tool-size`: 1.1 × control height on PC, 44 px on touch), with medium-radius corners.
- **Groups:**
  - Library and Contents on the left. They get icons; below 900 px only the icons show, and the names stay for screen readers.
  - The title, on one line with an ellipsis.
  - The page pill.
  - A thin separator, then the view controls.
  - The equation count as a muted badge that pulses while indexing (off with reduce-motion).
- **Appearance is an "Aa" glyph button**, with the name in its accessible label and tooltip.
- **The split layouts are one segmented control:** the chosen layout is a raised tab mixed from the text color, so it shows in light and dark themes alike.
- **Zoom is one pill (− level +).** The level stays a native `<select>` (keyboard, screen readers, the Android picker) with `appearance: none` and our own chevron.
- **Page pill:** the field is borderless and as wide as the longest page number, with the number in semibold; "/ 1000" is muted.
- **Icons are inline SVG paths in `currentColor`** (`ToolbarIcon.tsx`): no icon dependency and no hard-coded colors.
- Checked in all four presets on the PC and tablet emulations, and on the Tab S6 Lite.
- **Bottom/marker bar, same language (follow-up):**
  - ↩ Return is a `tool-button` with a U-turn icon. It is accent-tinted when there is somewhere to return to, and muted when not.
  - Markers are borderless pills tinted 14% with their own palette color, darker on hover and press.
  - "Add marker" is a bookmark-plus icon with a "Marker" label, icon-only below 900 px.
  - Heights follow `--tool-size` (44 px on touch). The accessible name is now "Return" (was "↩ Return").

## Pixel-exact page display (2026-11-27, user report: "letters always look kinda blurry on the tablet")
- **Cause:** the full-quality bitmap never landed 1:1 on device pixels, so the browser resampled every pixel and text stayed soft after the sharp pass ("tries to focus but never to a good amount"). Three offenders, all measured at DPR 1.5:
  - The render width was quantized to 16 px, while the canvas was stretched to the sheet's CSS width: about 1.5 device px of stretch on a page.
  - Slots were placed at fractional device offsets. The scroller itself sits at 84.375 CSS px (toolbar heights are `calc(… × --ui-scale)`).
  - Chrome keeps `scrollTop` in whole CSS px, so at DPR 1.5 every odd scroll offset is half a device pixel. Chrome's compositor does not snap it (a screenshot showed blur there). Snapping our own scroll writes doesn't help, because Chrome rounds them again.
- **Fix:**
  - Full quality renders at `round(cssWidth × dpr)`. The low-res stage and 16 MP-capped renders still quantize to 16 px: they are stretched anyway.
  - A canvas holding the exact-width bitmap gets CSS size `bitmap / dpr` (`pixelExactCss`), at most a third of a CSS px off the sheet; anything else fills the sheet.
  - Slot and crop offsets snap to the grid relative to the content's live origin, i.e. the container position minus the scroll (`snapToDevice` with an origin). The origin is measured on layout changes only. On scroll, slots are re-snapped only when the grid phase changes: a few transform writes, no layout, no render.
  - The detail overlay uses the DPR as its scale, so it lands on the same grid.
- **Evidence:** mean |screen − bitmap| over a text crop, in headless Chrome at DPR 1.5: before 4.2–4.9 in every case; after 1.1–3.0, including the half-pixel scroll. Regression test: `e2e/web-harness/sharpness.spec.ts`. Bench unchanged.
- **Limit:** a scan is only as sharp as its images. A 300 dpi scan shown wider than its native pixels still looks soft; this fix removes our extra blur, not the scan's.

## T2.2.6 Marker management (2026-11-27, user request)
- **Where:** the chip's own menu (long-press on touch, right-click, Shift+F10 / context-menu key), because the sidebar Markers tab is easy to miss on the tablet. The sidebar keeps its controls and gains dot swatches.
- **Dot color is separate:** `Marker.dotSlot` is optional; absent means "follow the marker color" (older records, and markers never set apart). Optional field, no index: no Dexie version needed. Palette slots, never colors (§10.1).
- **Delete has Undo** for 6 s in the marker bar (no toast component exists yet). Undo rewrites the held live record (`putKnown(m, {})`).
- **Bug found and fixed:** a delete queued behind other marker writes (rename, Undo) was lost on an immediate reload; the "one request survives a reload" rule only holds when nothing is queued ahead. Marker writes now go through `MarkerJournal` (localStorage, synchronous, per book), cleared when each write lands and replayed on load when newer than IndexedDB.

## Folders: keep in place, copy or move (2026-11-27, user decision)
- Adding a book to a folder asks: keep in place (link), copy to app storage, or move. Move copies into a visible device folder the Files app can reach, verifies the copy, then deletes the original. This is the only path that may delete a user's PDF, and only on that explicit choice. It supersedes PLAN.md §9.2 "files are copied into app storage". To do in 2.4.

## T2.2.5 Page text quality (2026-11-27, user request: "improve the quality of the letters")
- **Page image (§10.1) wired at last:** brightness, contrast and gamma existed as settings but drew nothing. They are now stages of the one GPU filter, applied **before** the theme recolor, so the sliders act on the page as printed (dark ink, light paper) whatever the theme.
- **Sharpening is new** (not in PLAN.md, approved by the user): a 3×3 unsharp kernel (`feConvolveMatrix`, `preserveAlpha`, `edgeMode="duplicate"`), off by default. It runs once per bitmap draw, not per frame.
- **Per book** (`store.update('book', …)`): a faint scan needs them, a crisp digital PDF doesn't. The gamma slider starts at 1, since lightening text never helps reading.
- **Cache keys:** `PageFilterSpec.key` describes the whole chain; it replaces the matrix key, so crops and windows redraw when any slider moves.
- **Fonts:** `useSystemFonts: false`. PDF.js otherwise asks the OS for non-embedded standard fonts, and Android has no Times, so such text fell back to a generic serif. The bundled standard fonts are already shipped. Scans with an invisible OCR layer are unaffected.

## T2.2.7 Printed page numbers (2026-11-27, user request)
- **What the user saw:** equation lists said "p. 87" (the PDF index) while the book prints 74. Contents shows only titles, so the reference is the book's printed numbering.
- **Sources, best first:** the per-book setting `page.firstPrintedPage` (1-based PDF page of printed page 1, 0 = auto), then the PDF's page labels when they differ from 1, 2, 3…, then detection. Detection samples 12 pages across 10–90% of the book (the PDF.js worker extracts their text) 1.5 s after open, so it doesn't compete with the first renders. Each bare 1–4-digit number in the top or bottom 10% votes for an offset. It needs ≥3 agreeing pages and at least half of the pages that had a number, so OCR noise and chapter numbers in running heads are outvoted.
- **Internals unchanged:** pages stay 0-based PDF indices everywhere; `pageNumberText` only names them in the UI ("p. 74", "PDF p. 4" before printed page 1).
- **Not changed:** the toolbar page box (typing a printed number would need label → index lookup and an unambiguous total). It can follow if wanted.

## T2.2.8 Numbered chapters in Contents (2026-11-27, user request)
- Many outlines carry bare chapter titles ("Introduction"); the book numbers them, so Contents shows "1 – Introduction" (an en dash, the typographic form of the user's "1 - Introduction").
- **Rules (core `numberChapters`):** the top-level entries are chapters, unless they are "Part …" entries, whose children are the chapters (counted continuously). A list of front and back matter names (English and Portuguese: Preface, Contents, Index, Bibliography, Sumário, Prefácio…), plus appendices, stays unnumbered. A title that already starts with a number ("1 Introduction", "Chapter 2", "IV.") is left alone, and its number sets the count.
- Display only: titles and destinations are untouched; the number is a muted span inside the same button, so screen readers hear "1 – Introduction".

## T2.2.3a Pinch + main-thread fixes (2026-11-30, measured on the Tab S6 Lite)
- **Pinch preview by transform:** while two fingers move, only `transform: scale(s)` on the content (origin at the pinch point in content coordinates), at most once per frame; one `zoomBy` on release. The release anchor is recomputed from the content point, since two fingers also pan natively (`touch-action: pan-x pan-y`). Ctrl+wheel keeps per-frame relayout (desktop, no issue).
- **Per-device whole-page cap** (`MAX_PAGE_PIXELS`: desktop 16 MP, tablet 6 MP): at 180% three 16 MP canvases (~190 MB) made 150–1500 ms release frames. 6 MP still holds a landscape fit-width page whole (≈5.4 MP), so normal reading stays pixel-exact; above it the existing detail render sharpens the visible part.
- **Forced layouts (a regression from the sharpness fix):** `gridOrigin` read scroll offsets per slot after style writes, and `update`/`detailFor` read scroll/client sizes after canvas draws. One viewport snapshot per update (`view`); grid re-snapping only once motion settles. This removed nine 54 ms long tasks per fling run, which I had first blamed on the SVG filter.
- **Measured and ruled out:** CSS `filter: url(#…)` on canvases does not render in this Android WebView (the page showed unfiltered), so the theme filter can't move to the compositor that way. An isolated filtered `drawImage` costs ~1 ms.
- **Fling preview at ¼ scale** above 4 CSS px/ms (`PREVIEW_FACTOR`): a small gain in portrait (p95 50 → 33–50).
- **Results:** landscape fling p95 16.8 ms (budget 22) ✓; pinch ✓; portrait fling still 33–50 ms → T2.2.3b.


## T2.2.4 Keep screen on, rotation lock, extra dim (2026-11-30)
- **Keep screen on while reading** (§10.1): new global setting `ui.keepScreenOnMinutes` (0 = off, 1–120, default 10). The lock is held while a book is open and released after that many minutes without input (scroll, tap, key, wheel), then retaken on the next input. Without the idle limit a tablet left on the desk with a book open would never sleep. Core `KeepAwakePolicy` holds the logic; reader-ui `useKeepAwake` (in BookView) listens to input in the capture phase and costs one comparison per event while the lock is held. The Library never holds it. Uses `Platform.keepAwake`, which existed but was never called (web: Wake Lock API; Android: `FLAG_KEEP_SCREEN_ON`).
- **Rotation lock:** new optional `Platform.setOrientation('auto' | 'portrait' | 'landscape')` and global setting `ui.orientation` (default auto). Android implements it with `setRequestedOrientation`: `USER_PORTRAIT` / `USER_LANDSCAPE` (the 180° flip still follows the sensor), `UNSPECIFIED` for auto (back to the system rotation setting). Browsers can lock only in fullscreen, so the web hosts leave it out and the Appearance menu hides the control.
- **Extra dim** already existed (T1.1.6b, overlay 0–80% over everything, including the bars), which goes below the system's minimum brightness. Nothing changed.
- **UI:** an Appearance "Screen" group: Keep screen on (Off, until 5/10/30 min, 1/2 h idle) and Rotation (Auto, Portrait, Landscape) where supported.
- **Not verified on the tablet** (it wasn't available): the native orientation call compiles and is unit-tested through the bridge fake; check it on the device next time.

## T1.5.3 Ink input layer (2026-11-30)
- **Who writes (core `resolvePointerAction`):** a pen always writes (PC and tablet), its barrel button (`buttons & 2`) or eraser end (`buttons & 32` / `button 5`) erases; a mouse writes only in draw mode, main button only; touch and unknown pointer types never write. A press on a link or control on the page navigates, so a pen tap still opens an equation.
- **Pens vs. native scrolling:** Chrome applies `touch-action` to pens like fingers, so a pen drag would scroll. A non-passive `touchstart` listener prevents only touches whose `touchType` is `stylus`; fingers keep native, compositor-driven scrolling. Cost: Chrome waits for the main thread at the start of each touch sequence (the handler is a few comparisons). `touchmove` listeners were avoided on purpose.
- **Samples:** every coalesced event is a point; predicted events only feed the wet preview (T1.5.4). Mouse pressure is a constant 0.5. Points are in whole-page space (points), computed from the cached container origin, so no layout is forced per sample. Strokes are thinned (RDP 0.3 pt) on pen-up.
- **One controller per open book** (`InkController`, React-free): tool state, loaded page models, change events; every pane gets the same one. Undo/redo act on the page edited last (Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z). An eraser drag that crosses onto another page starts a new undo step there.
- **Draw mode:** the key is the `ink.drawToggleKey` setting (default `d`), listed in shortcuts.ts. Esc leaves draw mode. The cursor is a crosshair while drawing.
- A pointer cancel (palm, system gesture) drops the unfinished stroke.

## T1.5.4 Ink rendering (2026-11-30)
- **`perfect-freehand` 1.2.3 in core** (a known dependency, ~3 KB gzipped, maintained): outlines are pure math in page space, so core `strokeOutline` is unit-tested and one outline serves every zoom. Pen: pressure varies the width (thinning 0.6); highlighter: constant width. Streamline is low (0.3) because it trails the tip, which reads as latency. The wet preview and the dry stroke use the same options, so nothing jumps on pen-up.
- **Baked into the page canvas, not a separate dry canvas:** the page bitmap is drawn, then its strokes, on the same canvas (and on the high-zoom detail overlay). That is §5.2's "rendered with the page" for the canvases on screen: scrolling past an inked page costs one bitmap draw, and no extra canvas per page counts against the pixel budget. A new stroke is painted on top; an erase, undo of an add, or a theme change repaints the page from its cached bitmap plus all strokes. The render cache keeps PDF-only bitmaps, so ink never needs a re-render.
- **Path cache:** `Path2D` per stroke (strokes are immutable), keyed by pressure curve, in a WeakMap: it lives as long as the page's model is loaded.
- **Highlighters:** painted before pens on a full repaint (pen ink stays crisp on top) with `multiply` on light themes and `screen` on dark ones (the theme's own palette). The wet highlighter uses the same blend through CSS `mix-blend-mode`.
- **Wet layer:** one viewport-sized canvas per pane (`desynchronized` where supported), shown only while writing, drawn directly in the pointer handler (no wait for rAF). Its pixels count in the pane's canvas budget.
- **`scroll-1000-inked` moves to T1.5.5:** it needs ink on 200 pages loaded from storage, which is T1.5.5's load path; injecting strokes another way would measure something else.

## T2.2.9 Equation hotspots on the right place (2026-12-01, user report: "positioned wrong on the tablet")
- **Cause:** text positions were read in raw PDF user space: x without subtracting the page box's left edge, and page rotation ignored. Page images and sizes use the shown box (PDF.js viewport). In PDFs whose box doesn't start at (0, 0) (publisher trim/bleed boxes), every hotspot, and every equation crop, was shifted right by that offset. Rotated pages (common in scans) lost their text entirely. On the synthetic books (box at 0, 0) everything lined up, including on the tablet, so it showed up only in real books.
- **Fix:** core `viewportTextItems` maps text items through the page's viewport transform (origin + rotation) before `textRuns`; the scan path's bitmap width is the viewport width. `INDEX_VERSION` 2 → 3, so stored indexes (with the old positions) are rebuilt in the background on next open.
- **Second, smaller cause:** hotspot positions are fractions of the page size known when they were built; when the measured size replaced the first-page estimate (first open of a book whose pages differ in size), they weren't rebuilt. Their cache key now includes the page size, and `setSizes` rebuilds them.
- e2e `link-positions.spec.ts` serves a copy of a fixture with every page box moved by (50, 30) pt; it fails without the fix.

## T2.2.10 Equation link hint (2026-12-01, user request)
- **The request:** an option so that, when the page stops moving, links show they're interactive "without getting too much attention while reading". New global setting `equations.linkHint`: `settle` (default, what was asked), `always`, `off`. Appearance → "Show equation links".
- **settle:** when scrolling or zooming comes to rest (the scroller's idle point, 120 ms), references get a soft accent tint (16% accent) for 1.4 s. It fades in and out with opacity only, in 150 ms (0 with reduce motion). It never shows while moving, and the first scroll event removes it.
- **always:** a faint 1 px accent underline under every reference.
- **Cost:** the scroller toggles one `data-settled` attribute per rest point; the look is CSS (`.eq-link::after`, keyed on `:root[data-link-hint]`). No per-frame work, and no DOM writes per scroll event (a flag guards the removal).

## T1.5.5 Ink persistence (2026-12-01)
- **Shape:** one `pageInk` record per page (§5.1), the whole page encoded with the core codec. `InkController` loads a page's ink when the first view shows it and drops it (after saving) when the last view stops showing it. Saves are debounced 1 s, chained per page so they land in order, and flushed on `pagehide`, on a hidden tab and when the book closes. Erasing a page's last stroke tombstones its record.
- **Journal:** an IndexedDB write started in `pagehide` can be cut off, so every unsaved page is also written synchronously to localStorage (`reader.ink.<bookId>`, base64, whole page per entry), coalesced to one write per task. Entries found at open are saved first, and loads of those pages wait for that save. An entry is removed only when the save that wrote the same bytes lands.
- **Unreadable records** are never overwritten: the page shows what's drawn now, and the stored record stays for recovery.
- **Only pages with ink repaint after their load.** Repainting every page shown doubled the work of opening a book and caused an intermittent 50 ms long task in the theme-switch bench.
- **Bug found on resume:** the controller had a `destroy()` that set a permanent flag. React StrictMode (all three hosts) unmounts and remounts the memoized controller once, so in dev every later load and save was a silent no-op. Replaced with `close()` (journal + save now), which leaves the controller usable. Unit test added.
- **Storage:** a dense page (60 handwriting strokes × 150 samples, thinned) encodes to ~8 KB; a 1,000-page book written that densely is ~7.6 MB (§5.4: < 20 MB; core `storage-budget.test.ts`). ⚡ `scroll-1000-inked` seeds 200 such pages into IndexedDB, reloads, and scrolls: p95 16.8 ms (no ink: 16.7), 0 long tasks.

## T1.5.6 Ink toolbar (2026-12-01)
- **Where:** a vertical strip docked beside the pages (`ink.toolbarSide`, right by default) rather than floating over them, so it never covers text or competes with equation windows. The header's "Ink" button shows or hides it. It's hidden by default, and the draw key (`D`) shows it.
- **Contents:** mouse-draw toggle, pen, highlighter, eraser, 4 color swatches (the writing tool's theme colors), thin and thick, undo and redo (disabled when there's nothing to undo or redo on the last edited page).
- **Color and width are separate choices.** The presets setting (`ink.penPresets` / `highlighterPresets`, slot + width) gives the two widths and the starting color. Choosing "thick" doesn't switch to the second preset's color. Pen and highlighter each keep their own color and width, and the eraser hands back to the last writing tool.
- **Choosing a tool turns mouse drawing on** ("I want to write now"). Closing the toolbar turns it off. Pens draw regardless, and touch never draws (§5.3).
- **Remembered per viewer** in localStorage (`reader.inkTools`, `reader.inkToolbar`): the tool, colors, widths and whether the strip is open. This is a convenience, not data, so it's not in IndexedDB or the export bundle, and a damaged value is ignored. Mouse drawing always starts off after a reload.
- **No per-frame React:** the toolbar reads the controller through useSyncExternalStore with a cached snapshot. It re-renders on tool changes and once per finished stroke (undo availability), never per pen sample.
- The highlighter-multiply check from T1.5.4 now lives in e2e `ink.spec.ts`: it highlights a text line through the toolbar, the paper gets tinted, and the text stays dark.

## T2.3.1 Pen on the device, hover cursor (2026-12-01)
- **Bug found on the Tab S6 Lite:** in the Android WebView, S Pen strokes were cancelled after a few samples (`pointercancel`), and the page scrolled instead. The stylus touch was supposed to be prevented in `touchstart`, recognized by `Touch.touchType === 'stylus'`. That property is Safari-only, and Chrome leaves it undefined. Chrome fires `pointerdown` before `touchstart`, so the pen's accepted pointerdown now marks the following touchstart for `preventDefault`. The mark is cleared on pointerup/cancel, so a pen without touch events (Windows) never swallows a finger's scroll. Unit test with fake events, since desktop e2e can't produce a pen that also sends touches.
- **Hover cursor:** a hovering pen (pointer events with `buttons` 0, or 2/32 for the side button or eraser end) shows a dot the size and theme color of the stroke it would write, or a ring of the eraser's reach. One fixed-position element per pane, moved with `transform` (other writes only when its look changes). Hidden over links and controls, on pen down, and when the pen leaves. A mouse keeps its own CSS cursor.

## T2.3.2 Handwritten equation notes (2026-12-01)
- **Where:** under the text note of a floating equation window and of the touch bottom sheet: a "Write by hand" toggle and a page-colored pad, with its own 400 × 140 pt writing space scaled to the note's width. It's hidden until pressed, or shown when the note already has handwriting. Opening it grows a floating window by the pad's height, and the window's note area scrolls on its own, so a short window keeps the equation visible.
- **Input:** the same rules as pages (core `resolvePointerAction`), except the pad is always a writing area, so the mouse writes there without draw mode. Pens write and fingers scroll; the pen's touch is prevented the same way as on pages (T2.3.1). The tool, color and width come from the ink toolbar, so its eraser erases in the pad too, as does the pen's side button. The pad has its own Undo.
- **Storage:** `EquationNote.ink` (already in schema v1, never written before), the same codec as page ink. Written through a second `NoteSaver` (journal `reader.noteInk.<bookId>`, base64; '' = all erased) with the same pause, flush and recovery rules as typed notes. `saveInk` keeps the text and `saveText` keeps the ink. The Notes list shows notes that have only handwriting ("✎ Handwritten note").
- **Canvas budget:** the pad's canvas is a small UI surface (one per open note, ≤ ~0.5 MP), outside the page render cache, like the wet ink layer.
- **Bugs caught while building:** (1) the pad sat below the window's fixed height, so it was clipped and the clicks went to the page; (2) the erase was detected by comparing revisions at pointer up, after the moves had already changed the model, so it was never saved; (3) resizing the canvas inside the ResizeObserver callback looped the observer (now done in the next frame).

## T2.4.1 Folder data model (2026-12-01)
- **Schema version 2** adds `folders`, `folderItems`, `notebooks`, `notebookPages` and `storedFiles`. These are new tables only, so v1 rows are untouched (migration test: a v1 database with notes, ink and tombstones reopens at v2 intact; checked on the tablet's real database too). **Downgrade:** an older app build can't open a v2 database (Dexie refuses a lower version). That's normal for IndexedDB and only matters when installing an older APK over a newer one.
- **Membership lives only in `FolderItem`** (folder, kind, refId, order): one row per thing per folder, so a book in two folders is one book with two items. `Book.folderIds` (reserved in v1) stays unused, to avoid two sources of truth. Compound keys aren't unique (tombstones keep theirs); `add` reads and writes in one transaction and revives a removed item at the end.
- **Deleting a folder** tombstones the folder and its items, never the books, notebooks or files they point to.
- **Folder color** is a marker palette slot (0–5), resolved by the theme (§10.1), not a stored color. PLAN's `icon` field is left out until there's a UI for it.
- **Stored files** (images, other files): one record per SHA-256. Adding the same bytes again reuses the kept copy (`storageKey`).

## T2.4.2 Folder home (2026-12-01)
- **On the existing start screen,** above "Recent books": folder cards (a left band in the folder's theme marker color, name, "2 books · 1 image", "Opened …") and a dashed "+ New folder" card. Creating a folder goes straight into it, since the next step is adding books.
- **Folder view** replaces the start content: "← All folders", Edit (name and color, the same form as creating), Delete (asks first, says the books stay; tombstones the folder and its items), the folder's books (open, × to remove from the folder only), and "Add books from library" (checkboxes, several at once).
- **No empty tabs:** Files, Notebooks and Annotations tabs (§9.2) appear when there is more than books to show (T2.4.3–T2.4.5), not as placeholders.
- **The open folder is ReaderApp state,** so opening a book from a folder and pressing "Library" comes back to the folder. A fresh start shows all folders.

## T2.4.3a Add PDFs to a folder (2026-12-01)
- **`Platform.openFiles`** (optional) picks several files. Web: File System Access `multiple: true` (handles kept, so the books reopen), else `<input multiple>`. Android: `ACTION_OPEN_DOCUMENT` with `EXTRA_ALLOW_MULTIPLE` and a persistable read grant per document; unreadable picks are skipped natively. Hosts without it fall back to `openFile`.
- **`registerBook`** puts a PDF in the library without opening the reader: PDF.js reads only its identity (fingerprint, metadata title, page count). It reuses an existing book with the same fingerprint, keeps file access (keep in place), and leaves `lastOpenedAt` at 0, shown as "Not opened yet". Page sizes and the hash come on the first real open, as for any book.
- Several files are added one after another with "Adding 2 of 5…". A failure counts toward one calm message, and the others still go in.
- T2.4.3 is split: a (this), b (copy / move, Android native), c (images and other files).

## T2.4.3b Copy / Move PDFs into a folder (2026-12-01)
- **Asked once per batch** after picking: "Keep where they are" (default), "Copy into the app", or "Move to Documents/Reader/<folder>". Only hosts with `Platform.keepFile` ask (Android); the web keeps in place without a question.
- **Copy** goes to app storage, `files/books/<sha256>/<original name>`: the same bytes are stored once, and the copy is read back and hashed before use. The book's handle now points to the copy (`registerBook({ replaceHandle })`), and the old grant is released.
- **Move** (Android 10+, no storage permission: MediaStore with RELATIVE_PATH `Documents/Reader/<folder>`, IS_PENDING while writing) is the one path that deletes a user's PDF (user decision 2026-11-27). Order: copy while hashing, read the copy back and hash it, compare, and only then delete the original with `DocumentsContract.deleteDocument`. On a mismatch or error the partial copy is deleted and the original is untouched. If the original can't be deleted (provider refuses), both are kept and the user is told so. Android 7–9 offers Copy only.
- **Range handler:** `file:` URIs are served only inside the app's `files/books/` (canonical path check), so the page can't read other private files.
- **Folder names** are sanitized for the file system (`/\\:*?"<>|` and control characters become "-", max 80 characters).

## T2.7.1 In-app updates from GitHub Releases (2026-12-01)
- **User request:** a button on the tablet that installs the newest version from GitHub. Built from the kit in `docs/github-updates/` (from the user's Flux app). Overrides CLAUDE.md "no network at runtime" for this one path: the app goes online **only when the user taps** Check / All versions / Install. No background checks, no automatic downloads.
- **D1, where releases live:** the user chose to **make the source repo public** (supersedes "the repo must stay private"), under **PolyForm Noncommercial 1.0.0** (`LICENSE.md`, with Required Notice lines crediting the author; commercial use needs permission). Before going public, the history was scanned (no secrets, keys, tokens or textbook files), and every commit's author email was rewritten to the GitHub noreply address (user's choice). That changed all commit hashes; the hashes quoted in the docs were remapped.
- **D2, signing key:** the existing Android debug key (generic `CN=Android Debug` certificate, no personal data), so the app already on the tablet updates without an uninstall. Backed up outside the repo (`Documents/Reader-signing-key/`, with a README); `local.properties` (`reader.keystore=`) points both build types at it. The keystore is never published. The release script refuses an APK whose certificate SHA-256 isn't `f17e30…5947`.
- **D3–D6:** on demand only; test versions are GitHub pre-releases behind "Show test versions"; Android only (no desktop build); older versions are downloaded and saved to Downloads with "uninstall first" steps.
- **Architecture:** the kit's pure-Kotlin core lives in a JVM Gradle module, `apps/android/android/updater` (kotlinx-serialization-json tree API + coroutines; JUnit 5 tests against `FakeGitHub`, incl. the release script's real manifest). The app module adds the Kotlin plugin, `AppUpdater` (the kit's view model as an app-wide singleton, so a download survives WebView reloads), `ApkInstaller` (PackageInstaller session, `UpdateInstallReceiver` not exported, mutable PendingIntent) and the `ReaderUpdater` plugin (`state` events). Web side: optional `Platform.updates` (`AppUpdates` in core), `apps/android/src/update-state.ts` narrows the plugin JSON, `reader-ui/src/updates/` renders App updates on the start screen and "Updated to X" once. New permission: `REQUEST_INSTALL_PACKAGES`. APK size grows by roughly 1.5 MB (Kotlin stdlib, coroutines, serialization).
- **Releases:** `scripts/release-android.ts <version> [--dry-run]`: checks (versionName = version, versionCode = previous tag's + 1, a CHANGELOG section, clean tree, new tag), then lint, typecheck, tests, updater tests and `assembleRelease`. It reads the real values with aapt2 and apksigner, writes `reader-release.json` (schema 1) and the notes, tags, pushes and runs `gh release create` (`--prerelease` for `-suffix` versions, `--latest` otherwise). Versions start at 0.2.0 / code 2 (the tablet had 1.0 / code 1).
- **Release vs dev builds:** releases are `assembleRelease` (not debuggable, so the WebView can't be inspected over CDP). Dev work keeps installing `pnpm build:android` debug APKs over it with `adb install -r`. Same key and the same versionCode as the last release (build.gradle holds it), so either replaces the other. Android refuses a lower versionCode over a non-debuggable release, so never lower it.
- **Device test (2026-12-01):** v0.2.0 installed on the tablet from the public release (over 1.0, data kept). Then 0.2.1-test1 was found with "Show test versions", downloaded and verified. The one-time "Install unknown apps" round trip continued the install by itself. **Google Play Protect then showed "App nocivo bloqueado" (harmful app blocked)**, probably because the APK is sideloaded, unknown to Google, and signed with a debug-named certificate. *More details › Instalar assim mesmo* installs it. The user did that, and the app restarted on 0.2.1-test1 with "Updated to" and the library intact. The block never reached our session callback, which left the UI stuck on "installing". Fix: on resume, a session Android no longer knows (checked after 2 s) resets the UI with the Play Protect hint, and `STATUS_FAILURE_BLOCKED` adds the same hint. Ships in the next release.

## T2.7.2 Update log, top-right Updates and Appearance buttons (2026-12-01)
- **User requests (2026-12-01):** an update log with significant and minor changes, shown before installing and after updating, and a button to see all logs. Then: put the update options behind **one button in the upper-right corner** (opening logs and options), and an **Appearance** button to its left with the theme options of the in-book menu.
- **One parser for both sides:** `core/updates/changelog.ts` has no imports, so `scripts/release-android.ts` loads it directly with Node; the app bundles `CHANGELOG.md` with Vite `?raw` and parses it at runtime (tiny). Version order matches the Kotlin `Version` (tests on both sides).
- **Manifest:** `changes` added without a schema bump (older apps ignore unknown keys). Releases made before it fall back to the bundled log's entry, then to their plain notes.
- **"Updated to" shows every version since the old one:** native now also stores `last_version_name`; on the first start after an update the UI gets `from`. The first update from 0.2.1 (which didn't store it) shows only the new version's entry.
- **Appearance on the start screen** reuses `AppearanceMenu` with `scope="app"`: hides "Original colors for this book", trim, "Book page 1 is", and the page-image sliders (all per-book). Everything else is global.
- **Equation highlight fades** (user request): the settle tint and the hover tint fade in (250 ms) and out (450 ms), opacity only, on pseudo-elements. This is longer than the §10.1 150 ms cap, by the user's request. New tokens `--duration-hint-in/out`, set to 0 under reduce-motion.


## T2.8.1 Status messages in the middle of the screen (2026-12-01)
- **One status layer** (`reader-ui/src/feedback/`): a pure `feedback-store.ts` (one message at a time, a newer one replaces the older; timing unit-tested with fake timers) and `<StatusLayer>`, mounted once by `FeedbackProvider` in `ReaderApp`. The layer is `position: fixed`, ignores pointers except on the card, and sits just under the comfort overlays (so warm filter and dim apply to it too). It replaced the start screen's status line, the folder screens' error lines, the folder "Adding 2 of 5…" line and the book bar's error text.
- **Tones:** info in `--color-text`, errors in the new `--color-danger` (one per preset, ≥ 4.5:1 on background and surface, tested in core; custom themes take their base preset's). Info fades out after 4 s; errors, messages with an action and progress stay until tapped (or the × for keyboard users).
- **Actions inside the message:** "Choose “book.pdf” again" is now the message's own button, instead of a button that appeared in the start screen's flow.
- **No "Opening…":** the start screen stays as it is while a book opens (it used to hide the library, which made the screen jump). A spinner ring appears only if the work takes over 400 ms (`BUSY_DELAY_MS`). A file picker's wait doesn't count (it's the user choosing); a URL fetch does. Adding a single PDF to a folder shows only the delayed ring; several show "Adding n of m…".
- **Opening over an open book** (drop, Android "Open with") now keeps the current book on screen until the new one is ready, and a failed open leaves it there. The old session is closed in an effect after the new view has replaced it, so the old view saves its place before its document closes (replace-book e2e caught closing it first).
- A second open that arrives while one is in flight is ignored (its file closed), replacing the old disabled "Open file…" button, which flashed.

## T2.8.2 Transition animations and Fast mode (2026-12-01)
- **Plan confirmed by the user** (2026-12-01, "the plan is good, build it"), as written in IMPLEMENTATION.md.
- **Entrance animations only.** A view or window fades (windows also rise 6 px) as it mounts; closing is instant. Exit animations would mean delaying unmounts in React (Esc, focus return and saving all run on unmount), which adds risk for little gain. Status messages still fade both ways (T2.8.1). Going back (book → start screen, folder → folders) reads as a cross-fade because the incoming view fades in.
- **What animates:** `.reader-shell`, `.book-view`, `.folders`, `.folder-view`, the sidebar and the Updates backdrop fade (`--duration-view`, 180 ms); Appearance, Updates, the equation palette, trim editor, marker menu, folder forms and the manual-equation form fade and rise (`--duration-enter`, 160 ms). The equation popup, pinned windows and tablet sheet keep their own keyframes, now on the same tokens.
- **Cheap on the tablet:** CSS keyframes on opacity and `translate` only (compositor thread, no JS per frame). They promote the element only while running, so no lasting `will-change` layers (the plan's "set for the animation, removed after" comes free). The rise uses the `translate` property, not `transform`, because pinned windows are placed with an inline `transform` that a keyframe would override. The book view fades as one group; page canvases, scrolling, zoom and ink never animate.
- **Fast mode:** `ui.motion: 'full' | 'fast'` (default full; an added key, so stored settings resolve without migration). Appearance › Screen › Transitions: *Smooth* / *Fast (no animations)*. Fast, app reduce-motion "on", and system reduce-motion (unless the app says "off") set every duration token to 0 and switch off the infinite animations (busy ring, indexing pulse).
- **Bench `motion`:** Appearance ×5 and Library → book, run in Fast mode and then Smooth (harness `?motion=fast`). Windows: 0 long tasks, 0 extra dropped frames. Book open: ≤ 1 extra dropped frame, because the open itself drops 1–2 frames in *both* modes on the headless software GPU (measured over 5 runs: Fast 1–2, Smooth 1–2). The Tab S6 Lite check is still to do.

## T2.8.3 Icons with hold-to-label (2026-12-01)
- **`IconButton`** (`reader-ui/src/controls/`): a button with `label` (its `aria-label`, so screen readers and tests keep the words), an optional `hint` (longer text such as a shortcut, "Undo ink (Ctrl+Z)"), an optional `icon` from `ToolbarIcon` and optional children (visible label, swatch, custom drawing).
- **One hint element** for the app, outside React (`hold-hint.ts`): showing it changes text, measures once and moves it with a transform. No re-render. It sits under the comfort overlays like the status layer, uses theme tokens, fades with `--duration-normal` (0 in Fast mode). Placement is pure (`hint-position.ts`, unit-tested): centered above the button, kept 8 px from the edges, **below** the button when there's no room above (the book toolbar is at the top of the screen).
- **Triggers:** touch/pen press held 450 ms without moving more than 8 px shows it. On release the click is swallowed (a native listener on the button stops it before React's root listener), and Android's long-press context menu is prevented. Mouse hover of 600 ms shows it, and a click acts at once. Keyboard focus (`:focus-visible` only) shows it at once.
- **Converted:** equation window (Go to → arrow into a page, Adjust → crop marks, Close → ×), tablet sheet (Go to, Pin → pushpin, Larger/Smaller → chevrons, Close), book toolbar (Library, Contents, Ink), Appearance, layout picker, marker bar (Return, Add marker), the ink toolbar (every button), handwriting buttons, and the folder's "remove book" ×. New icons: go-to, pin, crop, close, chevron-up, edit.
- **Kept as they are:** marker chips (their own hold opens the marker menu), text buttons in forms and windows (Save crop, Reset, Install…), and `title`s on non-buttons (book title, equation count, swatch labels). VersionRow's long explanation stays a `title` on a text button.
- Disabled buttons get no hint (browsers send no pointer events to them).

## T2.4.3c Images and other files in folders (2026-12-01)
- **Kept in the app's own storage, deduplicated by SHA-256** (§9.2): a `StoredFile` record per content (`putByHash`), a `FolderItem` of kind `image` or `file` per folder. Unlike books, these are always copied (§9.1: "Stored in the folder"); no Keep/Copy/Move question.
- **Platform:** three optional methods. `storeFile(file)` returns `{ storageKey, hash }`. `openStored(key, info)` reopens for reading (null when gone). `viewExternally(key, info)` returns `'opened' | 'no-app'`.
  - **Android:** the native `keep` copy gets `into: "files"` (`files/files/<sha256>/<name>`, beside `files/books/`) and returns the hash it already computed. `DocRangeHandler` serves that folder too, and no other private path. `view(uri, mime)` shares the file through the FileProvider (`<files-path name="stored" path="files/">`, checked against the canonical path) in an `ACTION_VIEW` chooser.
  - **Web/extension:** the origin private file system (`stored/<sha256>`). Hashing uses `crypto.subtle.digest`, which runs off the main thread (CLAUDE.md "hashing in workers"). There's no `viewExternally`, so other files are **saved** (download / save picker) instead.
- **Classification** (`core/folders/file-kind.ts`): PDFs are always books, even when picked with "Add images or files…" (they go through the usual add-PDF flow). PNG, JPEG, WebP, GIF and BMP are images; HEIC and TIFF (which the WebView can't decode) and everything else are files. The MIME type is guessed from the extension when the picker reports none; source files get `text/plain`, so more viewer apps offer to open them.
- **Folder screen:** a second section, *Images and files*, as a light list (type icon, name, size). **No thumbnails yet:** decoding a 12 MP photo for a list costs ~48 MB, which needs the render-cache budget (§9.4, later).
- **Image viewer** (`ImageViewer.tsx`): full screen, photo in its own colors (themes recolor pages, not photos). Pinch / wheel / buttons / `+ - 0` keys zoom; drag pans; double tap toggles fit ↔ 2.5×; Esc closes. Never enlarged past 100 % to fit. Math in `core/layout/image-view.ts` (tested). Gestures set `transform` directly, with no React render per frame. **Writing on images** (§9.1) is not part of this task: it comes with notebooks' ink (2.5).
- Removing a file takes it out of the folder; the stored bytes stay (a later purge can collect unreferenced files).

## T2.4.4 Share → Add to folder…, folder tabs (2026-12-01)
- **Android:** one intent filter labeled *Add to folder…* for `SEND` and `SEND_MULTIPLE` of `application/*`, `image/*` and `text/*`. It replaces the old "share a PDF to open it" filter; "Open with" (`VIEW`, PDFs) still opens the book directly. The plugin describes every shared URI and sends one retained `shared` event `{docs, failed}`. A share without files (a link) arrives empty and only shows a message.
- **Platform:** `onIncomingShare?(listener)` with `IncomingShare { files, failed }` (files already open). The web harness simulates it with `?share=1` and `window.__readerShare(files)`, for e2e only.
- **Sheet** (`ShareSheet.tsx`, over the start screen or an open book): what was shared, a button per folder, *+ New folder* (straight to the name form when there's no folder yet), *Just read it* for a single PDF, Cancel / Esc / tap outside.
- **Shared PDFs are copied into the app** (where the host can copy; on the web read in place). This differs from picked PDFs, whose default is *keep in place*: a share grants access only while the app runs, so a book kept in place couldn't be reopened later. No Keep / Copy / Move question: Move can't delete through a share grant.
- After adding, the start screen opens the folder. While reading, the book stays open and the message offers *Open folder*.
- **Tabs** inside a folder: *Files · Notebooks · Annotations* (ARIA tabs, arrow keys, Home / End). Notebooks and Annotations show a short "coming" note until 2.5 and T2.4.5.
- **Found and fixed:**
  - The folder screen re-rendered without end: a new book array each render re-ran the thumbnail effect. It's memoized now, and the share e2e checks for React's update-depth error.
  - Auto trim saved measured page boxes only every 50 pages, while the crop shows after 8. Closing the book early lost a crop already on screen, and `trim.spec` raced that. Boxes are now also saved whenever the crop on screen changes.

## T2.4.5 Annotations view (2026-12-01)
- **Rows** (`core/folders/annotations.ts`, tested): every non-blank equation note (handwriting alone counts), marker and inked page of the folder's books. Book by book in folder order, then by page; on one page markers, then notes, then ink. A note sits on the page where its label is first defined (index + the reader's crop fixes). A note whose label the index doesn't know goes last, with no page.
- **Filters:** book (a select, shown with 2+ books) and type (All / Notes / Markers / Inked pages, with counts). The list is virtualized.
- **Tap to jump:** `BookView` takes `startAt: BookTarget`, applied once after the saved workspace is restored, as a jump, so ↩ Return goes back to where the book was left. A marker restores its place and zoom; ink goes to its page. A note waits for the index, then goes to the equation and opens its window (the sheet on touch). If the loaded index lacks the label, it goes to the note's page.
- **Page numbers are the PDF's** (1-based) in this list. Printed numbers (T2.2.7) need the open document's page labels, so the book's own lists still show those.
- Loading reads ink records only for their page and date. Strokes are dropped right after reading.
- **Start screen Updates button** got an icon (an arrow into a tray) beside its text, like "Aa" on Appearance (user request 2026-12-01).

## T2.8.4 Return arrow only; press feel (2026-12-01, user request)
- The marker bar's ↩ Return is an icon button now. "Return" stays its accessible name and its hold hint (T2.8.3), so the e2e and screen readers are unchanged.
- **Pressing:** `-webkit-tap-highlight-color: transparent` on `:root` removes Android's blue flash. Buttons, tabs and radio/checkbox labels don't select their text or show the long-press callout when held. A pressed control darkens with `filter: brightness(0.86)` while `:active`: one rule for every theme, not animated.
- The repo stops tracking `.vscode/settings.json` (an editor setting VS Code wrote, committed by accident in T2.4.5); it's ignored now.

## T2.8.5–T2.8.6 Copy text and snip (2026-12-02, user request)
- **Two tools in the ink toolbar**, after the eraser: *Copy text* (an I-beam) and *Snip* (selection corners). They follow the ink input rules (`InkToolChoice` gains `text` / `snip`, `PointerAction` gains `select`): the S Pen and a mouse in draw mode select, fingers still scroll and zoom, and the pen's barrel button still erases. Nothing is written to the page.
- **Copy text** (`core/text/select.ts`, tested): the drag's two ends become carets in the page's text lines (the equation line builder, so split runs and OCR layers join the same way). The text between them is taken in reading order. Lines of a paragraph join with spaces, and a word hyphenated across lines is rejoined; a taller gap is a line break. While dragging, the taken line parts are highlighted (a few placed boxes, no React per move). On release it's copied, and a message shows the start of it. A page without a text layer says so. **Limit:** two columns on one baseline read across.
- **Snip** (`core/layout/snip.ts`, tested): the dragged rectangle (≥ 8 pt) is rendered alone through PDF.js's clip, at 4 px per point (≈ 288 dpi), capped at 4 MP. It's in the page's own colors (themes recolor only the screen), so an agent gets the clean page. It's encoded to PNG with `OffscreenCanvas` (`bitmaprenderer`, async `convertToBlob`): a one-off export bitmap, freed right away, outside the render cache. A panel shows it with *Copy*, *Share*, *Save*, *Close*.
- **Platform:** optional `copyText(text)` and `copyImage(png)`. The web uses the async clipboard (`ClipboardItem` for images). **Android:** the WebView has neither Web Share nor image clipboard writes, so a new native `send` writes the bytes to `cache/shared/` (only the latest is kept). It then opens the share sheet (`shareFile`, now native for every share) or puts a content URI on the clipboard (`copyImage`). Text copy uses the WebView's clipboard.

## T2.5.1 Notebooks: pages and pen (2026-12-02)
- **Phase 2.5 split** into T2.5.1 notebooks (pages, pen, add/delete pages), T2.5.2 typed text, T2.5.3 split screen in a folder, T2.5.4 equation drag-in, T2.5.5 snip into a notebook, T2.5.6 writing on images.
- **Paper:** A4 pages (595 × 842 pt). *Lined* rules every 24 pt below a 72 pt header band; *Grid* is a 5 mm grid; *Blank*. The ruling is CSS gradients on the page element in the theme's page text color (16%), so it costs no pixels and follows every theme. The template is fixed when the notebook is made (rename doesn't change it).
- **Ink reuses the book's engine** (§9.4): an `InkController` per open notebook whose backend reads and writes `NotebookPage.strokes` (same encoding), the same `InkInput` (pens write, fingers scroll), the same toolbar without Copy text / Snip (`InkToolbar selectTools={false}`) and the same journal class under the key `nb:<notebookId>` (never a book id). The mouse writes by default (draw mode on): a notebook is for writing.
- **`NotebookScroller`** is a small imperative page list (virtualized, visible ± 1, core `computeLayout`/`visibleRange`), not the PDF `PageScroller`: notebook pages have no bitmaps to render, crop or zoom. Page width fits the pane up to 900 CSS px (`notebookZoom`).
- **Memory:** a page gets its ink canvas only once it has ink, and canvases are freed when a page leaves the window. These canvases live outside the render cache (they hold no page renders); at most visible + 2 pages × one page-sized canvas, the same bound as the book's wet layer reasoning.
- **Page order:** pages are records with an `index`. Insert/delete run in one transaction that shifts the others (core `shiftForInsert`/`shiftAfterRemove`, tested); a deleted page is tombstoned. Reads order by index, then age (`normalizePageOrder`), so an interrupted shift still shows each page once. Because ink is keyed by page index, deleting a page first saves all ink (`ink.close()`), then remounts the pages with a fresh controller. Deleting the last page leaves one empty page (a notebook never has none). "Add page" appends; inserting in the middle comes if asked.
- **Where it was left:** `Notebook.lastPosition` (optional field, no schema version), written when scrolling settles and on close.
- **Opening:** full screen over the folder (like the image viewer), from the Notebooks tab. Creating a notebook opens it. Split screen with a book comes in T2.5.3.

## T2.5.2 Typed text on notebook pages (2026-12-03)
- **The tool:** *Type text* (a capital T) in the notebook's ink toolbar only (`InkToolbar typeTool`). It is the `text` select tool, so it follows the ink input rules: a pen or a mouse tap places a box (`NotebookScroller` is the `SelectSink` InkInput hands select drags to; `PageSelect` implements the same interface). A **finger tap** places one too (a `click` with `pointerType: 'touch'`), since fingers otherwise only scroll. A press that moves more than 8 pt places nothing. The notebook never saves `text` into the shared tool memory (in a book it means Copy text).
- **Boxes** (`core/notebooks/text-boxes.ts`, tested): in page points like ink, 14 pt text (line height 1.4), 260 pt wide, narrower near the right edge (≥ 80 pt), kept inside a 12 pt margin; the first line centers on the tap. Each is a `<textarea>` scaled by the zoom (`PageTextLayer`, imperative DOM per page slot), growing as lines are typed. Text is the theme's page text color; the caret and focus outline are the accent.
- **Editing only with the tool:** boxes take pointer events only while *Type text* is active (or while one has focus), so the pen writes over text and fingers scroll through it. Ink draws above text. A focused box shows a **move** handle (drag; one store write when let go) and a **delete** button, above the box, or below it near the page top. **Esc** leaves the box (the notebook stays open). A box left empty goes away; blank boxes are never saved.
- **Saving** (`NotebookTextStore`, tested): per page index, like ink. Every change goes synchronously to a localStorage journal (`reader.nbtext.<notebookId>`, the page's non-blank boxes), and to IndexedDB after 600 ms (`notebookPages.saveTextBoxes`, one transaction). A journal entry is cleared only if it still holds what was saved; an entry found at open wins over IndexedDB and is saved then. Deleting a page flushes text with the ink before indexes move. Text isn't part of ink undo (the textarea has its own).
- **No schema change:** `NotebookPage.textBoxes` existed since T2.4.1.

## T2.5.3 Split screen in a folder (2026-12-03)
- **Entry:** a **Split** icon button (two panes) in the folder's bar, enabled when the folder holds a book and a notebook. It opens the last split's book and notebook while they're still in the folder, otherwise the first of each (`core/folders/split.ts` `chooseFolderSplit`, tested).
- **Scope:** book + notebook only (the task). §9.3's book + book and book + annotations aren't built; the book's own split panes (T1.4.1) already give two views of one book.
- **Shape:** the shell's open-book state carries an optional `split` (folder, its books and notebooks, the open notebook, the ratio). `FolderSplitView` lays out the `BookView` (unchanged apart from `keysActive`) and a `NotebookView` in `embedded` mode (a region, not a dialog; doesn't take focus). Landscape: side by side; portrait (`orientation: portrait` media query): top and bottom.
- **Divider:** drag moves only a guide line (a transform); the panes resize once when it's let go, because a book relayout per frame would blow the 16 ms budget. Double-tap it (two taps < 350 ms, < 6 px of movement) or press Enter/Home for 50/50; arrow keys step 5%. Each pane keeps at least 20%.
- **Pickers:** a small select at the top of each pane. Another book reopens through the normal path (the notebook pane stays mounted); another notebook swaps the pane.
- **Closing:** the notebook's close leaves the book full screen. The book's Library button closes both and returns to the folder.
- **Keys:** both views listen on `window`; in a split, shortcuts go to the pane last touched or focused (`keysActive`), so Ctrl+Z undoes the notebook's ink after writing there, not the book's.
- **Remembered:** `Folder.lastLayout = { bookId, notebookId, ratio }` on every change (validated on read: `parseFolderSplit`). No schema change; the field existed since T2.4.1.
- **One render budget:** notebooks hold no page bitmaps (ruling is CSS; ink canvases only on inked, visible pages), so the book's render cache stays the only one; the split needs no second cache. Bench `scroll-folder-split`: both panes scrolling, p95 16.7 ms, 0 long tasks, heap 9.7 MB.
- **Limits:** the book's sidebars and equation sheet are still placed for the whole screen; a narrow portrait pane cuts the end of the book toolbar (it scrolls as before).

## T2.5.4 Equation drag-in (2026-12-03)
- **Handle:** equation windows and the tablet sheet get an *Add to the notebook* icon button (a page with an arrow) while a folder split is open. **Drag** it (pointer events, so the S Pen, a finger and the mouse all work; the Android WebView has no HTML drag and drop for touch) onto a notebook page: a small ghost `(3.6)` follows the pointer and the notebook pane is outlined while the drop would land. **Tap** it (or Enter) to add the equation in the middle of the notebook's view. A message confirms.
- **Embed** (`core/notebooks/embeds.ts`, tested): `NotebookPage.embeds` gets `{ kind: 'equation', bookId, page, bbox, label, x, y, w, h }` (the existing type; no schema change). Centered on the drop point, at 1.5 notebook pt per book pt (the equation window's scale, which reads better than the printed size), scaled down to fit the page, kept inside a 12 pt margin.
- **Drawing:** a `SplitBridge` (React context, plain mutable state) links the panes. `BookView` in a split registers its render scheduler, theme filter, page numbering and `goToEquation`; the notebook registers its drop target. Each embed asks the book's scheduler for its crop at the size it has on screen (`cropRequest` with a device-px-per-point scale), so it comes from **the same render cache and budget** as the book's pages (§9.4), drawn through the theme filter like equation windows. A theme change or another book re-registers, and the embeds redraw.
- **Away from its book** (the notebook alone, or another book beside it): the embed shows a dashed box with its tag (`(3.6) · PDF p. 74`: the printed numbering needs the open book). Tapping it says to open its book beside the notebook. Storing a picture of the crop would make notebooks heavy; §9.4 says embeds store only `bookId + page + bbox`.
- **Tag:** `(label) · p. N` under the embed, with the book's printed page numbers (T2.2.7) when it's open.
- **Tap an embed:** the book pane jumps to the equation (a remembered jump: ↩ Return comes back). A focused embed shows a remove button; Delete/Backspace removes it too. Embeds aren't movable yet (remove and drop again).
- **Saving:** `NotebookTextStore` became a generic `NotebookPageStore<T>` (journal + debounced IndexedDB write per page index); `NotebookEmbedStore` uses it with the key `reader.nbembed.<notebookId>` and `notebookPages.saveEmbeds`. Deleting a page flushes embeds with ink and text.

## T2.5.5 Snip into a notebook (2026-12-03)
- In a folder split, the snip panel shows **Add to notebook** first. It adds an embed `{ kind: 'snip', bookId, page, bbox }` (the snip's rectangle in page points) in the middle of the notebook's view, then closes the panel with a message. Outside a split the button isn't there.
- It's the T2.5.4 embed: drawn from the book's render cache at its size on screen (not the 4 px/pt PNG the panel exports), tagged `p. 74`, tap to jump the book there, remove from its focused button. `placeEmbed` takes an `EmbedDrop` (an equation or a snip); `placeEquationEmbed` stays as its alias.
- Away from its book a snip shows its tag only, like an equation embed: no image bytes are stored (§9.4).

## T2.5.6 Writing on images (2026-12-03)
- **Where it's stored:** an ordinary `PageInk` record with `bookId` = the image's `StoredFile` id and page 0, through the same backend, journal (`reader.ink.img:<fileId>`) and §5.1 format as a book page. No schema change and no new repository. Ids are UUIDs, so they never meet a book's. Images are stored once by content hash (T2.4.3c), so the same photo in two folders shares its ink. The folder's Annotations view (books only) doesn't list inked images yet.
- **Ink space:** the image scaled to 595 units wide (an A4 page's width in points, `core/folders/image-ink.ts`), whatever its pixel size, so pen widths look as they do on a notebook page.
- **Input:** the viewer's gestures stay as they were. Pens write (InkInput on a surface inside the stage stops their events). Fingers pan and pinch. The mouse pans until *Draw with the mouse* is on, or a tool is picked in the toolbar (picking a tool turns it on, as in the book). The ink toolbar is the book's without Copy text / Snip; Ctrl+Z / Ctrl+Y undo and redo.
- **Drawing:** two canvases the size of the screen, not the photo (a 12 MP photo would otherwise cost a 48 MB canvas). The dry one repaints the strokes through the view's pan and zoom, at most once per frame, while panning or zooming. The wet one shows the stroke being written, in the input handler. Both sit above the photo: React inserts the `<img>` after them once it loads, so they need `z-index: 1` (the bug found while building this).
- **Theme:** strokes store palette slots and take the theme's colors; the photo keeps its own colors (T2.4.3c).

## T2.6.1a Bundle format and merge (2026-12-03)
- **Phase 2.6 split** into T2.6.1a (core format and merge), T2.6.1b (storage export/import, `foreignRecords` store), T2.6.1c (buttons, gzip, Android share and open) and T2.6.2 (BLE sync, which needs new permissions on both apps: the user is asked first). T2.6.1a–c are also v1's T1.7.5.
- **Format** (`core/bundle/format.ts`): JSON `{ format: 'reader.bookdata', formatVersion: 1, createdAt, tables, files }`, with binary fields as `{ $bytes: base64 }` (core has its own base64: `btoa` is a browser global). The app gzips it. Tables carried: books, storedFiles, equationOverrides, equationNotes, pageInk, markers, settings, folders, folderItems, notebooks, notebookPages. **Not carried** (§7): the equation index (regenerable), Return points and workspaces (this device's place and layout). A bundle from a newer app can be read; its unknown tables are kept as they are and written out again on the next export.
- **Merge** (`core/bundle/merge.ts`, table-driven tests):
  - **Last write wins per record** by `updatedAt`. Tombstones are records, so a deletion travels like an edit. On a tie this device's copy stays.
  - **Books are matched by content:** `sha256` when both sides have it, else the PDF fingerprint. Each device gives a book its own id, so every reference is rewritten to the local id: notes, overrides, ink, markers, book settings, folder items and notebook embeds. A matched book keeps this device's `handleKey`, `lastPosition`, `lastOpenedAt` and `thumbnail`. A book only on the other device arrives without a file handle or thumbnail, waiting for its PDF to be opened.
  - **Stored files are matched by hash**, with folder items and image ink remapped the same way.
  - **One-per-thing records** are matched by their natural key as well as by id, so two devices' copies don't end up side by side: page ink (book + page; that index is unique), notes (book + label), overrides (book + label + page), settings (level) and folder items (folder + item). The newer copy is written under the local id. A live local row wins a key over a tombstone.

## T2.6.1b Bundle in storage (2026-12-03)
- **Dexie version 3** adds one store, `foreignRecords: 'id, table'` (`ForeignRecord { table, row }` plus the base fields). It holds rows of tables a newer app's bundle had, kept as they came (§7) and exported again. A new table only, so older rows need no upgrade. Migration test: v2 data opens at v3 and the store works.
- **`exportTables(db)`**: every bundle table in one read transaction, tombstones included, books without their `thumbnail` (a Blob this device makes again), plus the kept foreign rows grouped by table.
- **`importTables(db, tables)`**: one read-write transaction over every bundle table: read local rows, `mergeBundle`, `bulkPut` the writes. It all lands or none of it does. Foreign rows are put by `table/id` unless the kept copy is newer (`updatedAt` when the row has one). Returns rows written per table, rows kept and rows skipped.
- **Stored files' bytes** live with the platform (`storeFile`), outside IndexedDB, so the app handles them (T2.6.1c): `newStoredFiles(db, tables)` lists the incoming files this device doesn't have by hash; the app stores their bytes and sets this device's `storageKey` on those rows before `importTables`.

## T2.6.1c Export / Import data (2026-12-03)
- **Where:** two buttons beside *Open file…* on the start screen, *Export data…* and *Import data…*, in both apps (the extension and Android share the start screen). This also completes v1's **T1.7.5**.
- **Export:** `exportTables` plus the bytes of every live stored file (folders' images and files, read through the platform), then JSON and gzip **in a worker** (`transfer/bundle-worker.ts`, `CompressionStream`; CLAUDE.md: bundle (de)compression never on the main thread). A panel says what's in it and offers **Share** (Android: Quick Share or Bluetooth to the PC) and **Save**. The name is `reader-data-YYYY-MM-DD.bookdata` (`application/gzip`). **PDFs aren't included** (§8 "off by default": books are big and usually on both devices). Including them would be a setting, and isn't built.
- **Import:** pick a `.bookdata` file, gunzip and parse in the worker (plain JSON is accepted too), store the bytes of images and files this device doesn't have (`adoptFile` + `storeFile`, so the records point at this device's copies), then `importTables` in one transaction. A message lists what came ("Imported 3 notes, 1 inked page and 1 folder."), or says nothing was new. A file that isn't a bundle gets a calm message and changes nothing.
- **No Android intent filter** for `.bookdata`: a file with an unknown extension has no dependable MIME type to filter on, and an `application/octet-stream` filter would offer the app for every unknown file. On the tablet, a file received by Quick Share or Bluetooth lands in Downloads and is picked with *Import data…*.
- **After an import** the folder screens read the data again. A book that was imported but never opened on this device appears once its PDF is opened, matched by fingerprint/sha256.

## T1.7.4 Shortcut registry (2026-12-03)
- **Registry in core** (`input/shortcuts.ts`, tested): every shortcut, `matchesShortcut`, a canonical combo spelling (modifiers in Ctrl, Alt, Shift order, in any case; single characters lowercased), `comboOf(keyEvent)`, `resolveShortcuts(overrides)`, `shortcutConflicts`, `usedBy` and `formatCombo` (`Ctrl+E`, `Alt+←`, `Space`). `reader-ui/shortcuts.ts` keeps a **live, remapped list**. The book, the notebook and the image viewer look shortcuts up in it at key time, so a change applies at once with no re-render.
- **Remapping** uses the existing `input.shortcuts` setting (id → combo) at the **global** level. A valid combo replaces the shortcut's keys, `'none'` turns it off, anything else is ignored. **Fixed** (shown, not remappable): Go to marker 1–9 (nine keys), the browser's scrolling keys, and the mouse draw toggle, whose key is already the `ink.drawToggleKey` setting.
- **The `?` overlay** (`ShortcutsHelp`): opened with `?` anywhere outside a text field. Every shortcut with its keys. **Change** captures the next key press with its modifiers; a lone modifier waits for the key, and Esc cancels. **Off** and **Reset** (back to the default) are there too. Shortcuts that share keys show "Same keys as …" in the danger color. Conflicts are allowed but shown, so the user decides. While the list is open the book's keys stay quiet.
- New shortcut `shortcuts-help` (`?` / `Shift+?`). The built-in shortcuts have no conflicts (a test checks).

## T1.7.3 Comfort features (2026-12-03)
- **Appearance › Comfort** (global settings): *Interface size* 90–150% in steps of 10 (`ui.scale`), *Compact controls* (`ui.density`), *Reduce motion* (as the system / on / off), *Focus mode* with *Hide after* 1–10 s, and the *20-20-20 reminder*. Scale, density and reduce motion were already applied by `apply-theme`; they had no controls.
- **Focus mode** (`book/focus-mode.ts`): the book's two bars sit in one wrapper. With focus mode on, it overlays the top of the pages, and slides up and fades out after the delay (transform and opacity only, with the `--duration-enter` token, which is 0 in Fast mode and with reduce motion). It comes back on a mouse move, a tap (a press that moves under 10 px), or keyboard focus into it. Scrolling (wheel, fling, keys) leaves it hidden, because that's reading. It never hides while the pointer or focus is on it. The ink toolbar fades out with it. The state is an attribute on the book view with one timer, so a mouse move costs no React render. Outside focus mode the wrapper is `display: contents`, so the bars stay the book view's flex children. (Wrapping them first broke the tablet layout that puts the marker bar at the bottom.) With focus mode on a touch screen, the marker bar moves into the top overlay with the toolbar.
- **20-20-20 reminder** (`core/comfort/break-timer.ts`, tested): every 15 s the book counts reading time while the page is visible. A gap over a minute between ticks (sleep, a frozen tab) counts as a pause. After 20 minutes a calm message says to look about 6 m (20 ft) away for 20 seconds, and the count starts over. Off by default (§10.1).

## T1.7.2a Spread layout math (2026-12-03)
- **T1.7.2 split** into a (layout math), b (spreads in the page view and their setting) and c (page-turn and single-page modes).
- `computeLayout` takes `spread: 'none' | 'spread' | 'spread-cover'` (`page.spread`, already in the settings model). Pages share a row's top, and the row is as tall as its tallest page (top-aligned). `xs` is each page's left edge from the row's center line: the fold sits on the center, with half the gap on each side, and a single page is centered. `rowStart` and `rowHeights` let the visible range, the reader's place (`positionAt` anchors to the row's first page) and `scrollTopFor` work by row. `maxWidth` is the widest row, doubled about the fold so a row with an uneven pair still fits centered.
- `fitWidthZoom` takes `{ across: 2, gap }` for spreads: two pages of the common width and the gap fill the width.
- Without a spread every row is one page, and the existing layout tests pass unchanged.

## T1.7.2b Spreads in the page view (2026-12-03)
- **Appearance › Pages (this book)**: *One page* / *Two pages side by side* / *Two pages, cover alone* (`page.spread`, a book setting: a textbook's facing pages, or the cover alone so pages pair as printed). It applies at once and keeps the reader's place. `PaneSet.setSpread` broadcasts it to every pane and remembers it for panes opened later.
- **`PageScroller`**: `slotX` = content center + the page's `xs`, so one change places pages for rendering, links, ink, text selection and snips alike. Fit-width fits two pages and the gap. Fit-page fits that width, or the first page's height if that's smaller. Hit-testing picks the right-hand page when the pointer is past the fold, so a stroke lands on the page under it.
- **Whole rows mounted:** the overscan (visible ± 1 page, §4) is grown to whole rows (`wholeRows`, core, tested). Before this, a row just below the screen could get only its left page mounted (found by the e2e).
- Bench after the change: scroll-1000 16.7 ms, scroll-split-2 16.7 ms, scroll-folder-split 16.8 ms p95, no long tasks.

## T1.7.2c One page at a time and page-turn (2026-12-03)
- **Appearance › Moving through pages (this book)**: *Continuous scroll*, *One page at a time* or *Turn pages sideways* (`page.layout`: continuous / single / horizontal). Switching to a paged mode fits the page to the screen; you can zoom in again, and a page taller than the screen scrolls inside before the next one.
- **Both paged modes** use CSS scroll snapping on rows (`scroll-snap-type: y mandatory`, `scroll-snap-stop: always`), so the wheel and flings stay native compositor scrolling (§4) and stop at each page or spread. PageDown, PageUp and Space turn exactly one row (`turnTarget`, core, tested): native PageDown plus snapping sometimes landed on the same page.
- **Page-turn** adds ← / → and a sideways finger swipe (over 60 px and mostly horizontal; not while a zoomed page is wider than the screen, where the finger pans it). The new page slides in 32 px from the side it came from, with a fade (translate and opacity, `--duration-enter`: instant in Fast mode and with reduce motion). Under the hood the rows still stack vertically. That keeps one layout, one render path and the same place-keeping for every mode.
- **No tap-at-the-edge turn:** a tap near a page edge lands on equation links, ink and text selection. Keys and swipes cover it.
- The next row is already mounted and rendered (visible ± 1, grown to whole rows).
- ← / → are listed in the shortcuts overlay as fixed keys for page-turn mode.

## T1.7.1 Settings screen (2026-12-04)
- **A catalog in core** (`settings/catalog.ts`): every option of the screen as data (path, section, label, control, levels, an optional "shown when" condition and host requirement). Tests check that every leaf of the default settings is either in the catalog or in `NOT_ON_SETTINGS_SCREEN` with its reason. The reasons: manual crop (the trim editor), pen and highlighter presets (the ink toolbar), shortcuts (the `?` list) and tablet gestures (not wired yet: listing them would promise something that doesn't work). The tests also check that each control matches the setting's validation rule (choices = the rule's values, ranges inside the rule's range). `settingRule` and `RULED_SETTING_PATHS` are exported from `resolve.ts` for this.
- **The panel** (`SettingsPanel`): opened from **Appearance › All settings…** (in a book and on the start screen). It's docked to the right, so the pages stay in view and every change previews live (the store applies changes at once and saves shortly after). Sections: Theme, Page layout, Page image, Equations, Ink, Markers, Interface, Memory, plus Input with a button to the keyboard shortcuts list.
- **Levels:** with a book open, *Change for: This book / All books* (This book by default). Book-capable options write the book's level, and a value the book sets itself shows "This book's own value" with **Reset** back to the all-books value. Options that only make sense for every book (interface, ink, memory, warm filter, schedules) say "For all books" and always write the global level. Folder-level settings (v2) aren't edited here yet.
- The quick Appearance menu stays as it is: the common choices one tap away. The settings screen is the complete list.

## T2.2.11 Tablet tap gestures (2026-12-04)
- The `input.gestures` settings (two-finger tap = undo, three-finger tap = Return; §10.3) existed since T1.0.7 but did nothing. Now a two- or three-finger tap on the pages runs its action: undo ink, redo ink, ↩ Return, focus mode on/off, or nothing. Both are in **Settings › Gestures**.
- **Recognizer** (`core/input/tap-gesture.ts`, tested): all fingers land within 150 ms, none moves over 12 px, and the last lifts within 350 ms of the first landing. A pinch or a scroll moves too far, and a long press is too slow. One finger is never a gesture tap (that's a normal tap). A cancelled touch spoils the tap.
- **Listening:** capture-phase, passive pointer listeners on the book view, touch only, started on the pages. They never block scrolling or pinch (§4). The action runs through a ref, so the listeners are attached once.
- e2e: synthetic touch pointer events (Playwright's touchscreen does single taps only). **On the tablet:** check with real fingers.

## 2.x Folders in the Chrome extension (2026-12-04)
- Checked rather than built: the extension's viewer uses the shared `ReaderShell`, so folders, notebooks (typed text, ink), the book + notebook split and folder images (the web platform's stored files) already work there. `e2e/extension/folders.spec.ts` covers it in the unpacked extension (MV3 CSP).
- Housekeeping: phase headers 2.1, 2.4, 2.5 and 2.8 and the parent task T2.4.3 are ticked, since all their tasks are done.
