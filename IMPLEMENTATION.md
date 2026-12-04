# Implementation Plan — Task Breakdown

This file is the **work queue**. `PLAN.md` is the product/design spec: it says *what* and *why*. This file says *in what order* and *when a task counts as done*. Agents: read `CLAUDE.md` first.

## How to use this file
- Work on tasks **in order**, unless a task lists no dependencies on unfinished work.
- Each task has an **ID**, a **Spec** reference (sections in `PLAN.md`), **Deliverables**, and **Acceptance** criteria. A task is done only when every acceptance item is true *and* the Definition of Done in `CLAUDE.md` holds.
- When a task is finished:
  1. Tick its box: `- [x]`.
  2. Add a one-line note under it: date, commit hash, and anything surprising.
- If a task turns out to be too big, split it into `Tx.y.za`, `Tx.y.zb` here before starting.
- If a decision changes the spec, record it in `docs/decisions.md` and update `PLAN.md`.

Legend: 🧪 = must include automated tests · ⚡ = must pass `pnpm bench` budgets · 👤 = needs input from the user

---

# v1 — Chrome extension

## Phase 1.0 — Setup

- [x] **T1.0.1 Repository & tooling**
  - _Done 2026-11-16 · 915efa4 · TypeScript pinned to ~6.0 (typescript-eslint doesn't support TS 7 yet); Node 26 has no corepack, pnpm installed via npm._
  - Deliverables:
    - `git init`
    - `pnpm-workspace.yaml`
    - `.nvmrc` (current Node LTS)
    - `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`)
    - ESLint flat config + Prettier
    - Vitest workspace
    - `.gitignore` (`node_modules`, `dist`, `fixtures/private/`, `bench/results/`)
    - root scripts: `dev`, `build`, `test`, `lint`, `typecheck`, `bench`, `e2e`
  - Use the latest stable versions at setup time; the lockfile pins them exactly.
  - Acceptance: `pnpm install && pnpm lint && pnpm typecheck && pnpm test` all succeed on an empty project.

- [x] **T1.0.2 Package skeletons + import boundaries**
  - _Done 2026-11-16 · ccda5da · Boundaries enforced twice: core's tsconfig has no DOM lib, plus ESLint rules proven by scripts/lint-boundaries.test.ts. E2E covers the unpacked extension._
  - Deliverables:
    - `packages/core`, `packages/storage`, `packages/reader-ui`
    - `apps/chrome-ext` (CRXJS + Vite, MV3)
    - `apps/web-harness`: a plain Vite page hosting `reader-ui` with a web `Platform` adapter. It's used for bench, the tablet check and e2e.
  - Import rules, enforced by ESLint `no-restricted-imports`:
    - `core` has no DOM and no other packages.
    - `storage` may import `core`.
    - `reader-ui` may import `core` and `storage`, and never `chrome.*`.
    - apps may import everything.
  - Acceptance:
    - The unpacked extension loads in Chrome and its viewer page shows "Reader".
    - `web-harness` shows the same.
    - A forbidden import fails lint.

- [x] **T1.0.3 Platform adapter interface** 🧪
  - _Done 2026-11-16 · 284f687 · Shared impl in new packages/platform-web (see decisions). Playwright can't drive showOpenFilePicker, so e2e covers the <input> fallback._
  - Spec: §2.
  - `core/platform.ts` defines `Platform`: open a file, read a byte range, persist and restore file handles, save or share a file, keep the screen awake, get the device class (`desktop`/`tablet`).
  - Implementations: `apps/chrome-ext/src/platform.ts` and `apps/web-harness/src/platform.ts`.
  - Acceptance: `reader-ui` uses only `Platform`, never browser or extension APIs directly for these things.

- [x] **T1.0.4 Synthetic fixtures generator** 🧪
  - _Done 2026-11-17 · 8e77448 · Ground truth is checked against PDF.js extraction; committed fixtures must equal a fresh build. pdf-lib's Symbol font needs real Unicode (θ, ω). Long book: 2.8 MB, committed._
  - `scripts/make-fixtures.ts` uses `pdf-lib` to generate PDFs into `fixtures/synthetic/`, each with a matching `*.expected.json` (ground truth is known because we generate it).
  - Generated cases:
    - right-labeled equations, single- and multi-line
    - left-labeled variant
    - inline references, ranges (`(3.6)–(3.8)`) and `Eq.`/`Equation` forms
    - distractors (`Fig. 3.6`, `Section 3.6`, `(1998)`, `(a)`)
    - duplicate labels in an exercises section
    - a **1,000-page** "long book" for benchmarks
  - Acceptance: `pnpm fixtures` regenerates the files deterministically (same bytes every run).

- [x] **T1.0.5 Private fixtures from the user's book** 👤
  - _Done 2026-11-17 · e23c373 · The book is a scan with an OCR layer (scope widened, see decisions). Chapter 2 (pages 27–61): 98 equations (84 clean, 8 garbled, 6 missing from OCR), drafted from pixels, every page reviewed, 5 boxes hand-fixed._
  - Ask the user for 2–3 chapters as PDF (e.g. Craig, *Introduction to Robotics*) and store them in `fixtures/private/` (gitignored, never committed).
  - Hand-write `*.expected.json` for at least 40 equations (label, page, approximate bbox).
  - Tests that need private fixtures are **skipped** when the folder is missing, so CI stays green.

- [x] **T1.0.6 Benchmark harness** 🧪
  - _Done 2026-11-18 · dc01d0c · Production build via Vite API; headless shell (new headless ran rAF at ~1 fps). All §10.2 rows are pending budgets; misses exit 1._
  - Spec: §4, §5.4, §10.2.
  - `bench/` uses Playwright on `web-harness`. Each scenario is a script; the metrics collected are:
    - frame-time percentiles (rAF deltas)
    - long tasks (PerformanceObserver)
    - JS heap (CDP)
    - custom marks, e.g. `performance.mark('eq-popup-visible')`
  - `bench/budgets.json` encodes the §10.2 table. `pnpm bench` exits non-zero on a budget miss and writes `bench/results/<date>.json`.
  - Acceptance: a placeholder scenario runs and is compared against a dummy budget.

- [x] **T1.0.7 Design tokens & settings model** 🧪
  - _Done 2026-11-18 · cd3725d · Settings levels are validated (unknown in, clamped/ignored); presets tested for WCAG contrast; color lint is a script in pnpm lint; e2e renders all 4 presets._
  - Spec: §10.1, §10.3.
  - `core/settings/`: `Settings` types, defaults, and `resolveSettings(global, folder?, book?)` (deep merge where the more specific level wins).
  - `core/theme/presets.ts`: Paper, Sepia, Dusk and Night as data.
  - `reader-ui/styles/tokens.css`: all colors, spacing, radii, font sizes and durations as CSS variables. Themes switch by setting variables on `:root`.
  - Acceptance: `resolveSettings` is covered by tests, and lint forbids hard-coded hex colors in `reader-ui` outside `tokens.css` (stylelint or a simple grep in CI).

## Phase 1.1 — Viewer

- [x] **T1.1.1 Storage layer v1** 🧪
  - _Done 2026-11-18 · 0a15903 · Book.id is a UUID (hash/fingerprint are fields); positions are page + pageOffset, not scrollY; single-row tables upsert and revive tombstones. Dexie wraps errors thrown inside transactions._
  - Spec: §7.
  - Dexie schema version 1 with all v1 tables: `books`, `equationIndex`, `equationOverrides`, `equationNotes`, `pageInk`, `markers`, `returnPoints`, `workspaces`, `settings`.
  - `Book.folderIds` exists from the start.
  - Record helpers: `newRecord()` (UUID + timestamps), `touch()`, `softDelete()`.
  - Typed repositories, one per table. Tests use `fake-indexeddb`.
  - Acceptance:
    - repository CRUD and tombstone tests pass
    - a schema migration test pattern exists, for later versions

- [x] **T1.1.2 Book open pipeline** 🧪
  - _Done 2026-11-18 · c6f897a · First page in ~420 ms cold / ~360 ms warm on the 1,000-page book, 0 long tasks. PDF.js 6 `pageColors` disables its worker renderer, so themes recolor via a GPU color-matrix filter instead (see decisions). Interim single-page view until T1.1.3._
  - Spec: §3.1, §4 "Lazy file loading".
  - PDF.js loads through a custom `PDFDataRangeTransport` backed by `Platform.readRange` (`File.slice`), so the file is never read whole into memory.
  - Book identity:
    - immediate: `fingerprints[0]`
    - in the background: full SHA-256 in a worker using incremental hashing (`hash-wasm`)
    - if they differ from a stored record, they're reconciled
  - Page sizes are read once and stored in `Book.pageSizes`.
  - Acceptance: opening the 1,000-page synthetic book reaches the first rendered page in < 1 s on PC (⚡ scenario `open-cold`, `open-warm`).

- [x] **T1.1.3 Virtualized layout** 🧪
  - _Done 2026-11-18 · 1006c67 · core/layout (offsets, visible range, zoom-independent positions, zoom anchoring, fit zooms; property-tested). Imperative PageScroller: visible ±1 slots, transform-positioned, page-shaped blanks; max 2–3 slots alive while scrolling 1,000 pages. Interim render queue until T1.1.4._
  - Spec: §4.
  - Pure functions in `core/layout/`:
    - page offsets from sizes, zoom, gap and layout mode
    - `visibleRange(scrollTop, viewportHeight)`
    - scroll-anchor math for zoom changes
  - In `reader-ui`: an imperative scroller that keeps page placeholders only for visible ±1 pages. It must not cause React renders per scroll frame.
  - Acceptance: unit tests for layout math; scrolling the 1,000-page book keeps fewer than 10 page DOM nodes alive.

- [x] **T1.1.4 Render scheduler & cache** 🧪⚡
  - _Done 2026-11-18 · f36c0a7 · scroll-1000: p95 16.7 ms, 0 dropped frames, 0 long tasks, ≤ 4 page nodes, heap 4.5 MB. Frame budgets set to 17.5 ms (vsync jitter, see decisions). Tiles moved to T1.1.5 (custom zoom is what needs them)._
  - Spec: §4.
  - **Priority queue**, highest first:
    1. visible pages
    2. pages in the scroll direction
    3. marker and Return pages
    4. equation crops
  - **Cancellation:** pending renders are cancelled when their page leaves the needed set.
  - **Two-stage rendering:** low-res (0.5×) while scrolling fast, full quality after 120 ms idle.
  - **Limits:** `devicePixelRatio` capped at 2; canvases ≤ 16 MP; **tiles** at high zoom.
  - **Cache:** an LRU of `ImageBitmap` with a pixel budget taken from settings (PC 150 MB, tablet 60 MB). Freed pages call `page.cleanup()`.
  - Acceptance: ⚡ `scroll-1000` at p95 frame time ≤ 16.7 ms on PC; heap stays under budget after scrolling end to end.

- [x] **T1.1.5 Navigation & zoom** 🧪 (split 2026-11-18 into a/b/c; all done)
  - [x] **T1.1.5a** position restore, page-number box, keyboard navigation, `g` go to page (the acceptance e2e)
    - _Done 2026-11-18 · a12769c · Acceptance e2e passes (p. 300 → reload → p. 300), also on an immediate reload thanks to a synchronous localStorage journal (the async IndexedDB save on pagehide was cut off)._
  - [x] **T1.1.5b** zoom modes, Ctrl+wheel/pinch anchored at the pointer, tiles at high zoom
    - _Done 2026-11-18 · 13a80d0 · Fit width/page, presets 25–800%, Ctrl+=/−/0, Ctrl+wheel and touch pinch keep the point under the pointer; above the 16 MP cap a sharp "detail" render of the visible area overlays the page._
  - [x] **T1.1.5c** PDF outline sidebar
    - _Done 2026-11-18 · 6f84e79 · Contents sidebar with a collapsible tree; destinations resolved on click (XYZ/FitH/FitR/…). The fixture generator now writes real outlines (long-book: 25 chapters × 2 sections), verified against PDF.js._
  - Fit width / fit page / custom zoom; Ctrl+wheel and pinch zoom anchored at the pointer.
  - From T1.1.4: **tiles at high zoom** — when a page's full-quality render would exceed the 16 MP cap, render tiles for the visible area instead of capping its resolution.
  - Page number input; PDF outline sidebar; keyboard navigation (PgUp/PgDn, Home/End, arrows, `g` = go to page).
  - Last position restored per book.
  - Acceptance: e2e test — open a book, go to p. 300, reload, and it lands on p. 300.

- [x] **T1.1.6 Reading themes** 🧪⚡ (split 2026-11-19; all done)
  - [x] **T1.1.6a** settings store: global + book levels persisted, live, journaled
    - _Done 2026-11-19 · aae4dc6 · Stored settings load before the first render (no light flash for dark themes); changes journal to localStorage synchronously and save to IndexedDB after 500 ms._
  - [x] **T1.1.6b** appearance menu (presets, original colors, warm filter, extra dim, schedules) + overlays + ⚡ theme-switch / scroll-1000 in Night
    - _Done 2026-11-19 · eecec04 · theme-switch 2.8 ms (budget 200), scroll-1000-night p95 16.7 ms. Found and fixed: live theme changes didn't redraw (the shared filter's url never changes)._
  - Spec: §10.1.
  - Theme presets apply to UI tokens and to pages via the page-recolor matrix, applied as a GPU filter when cached bitmaps are drawn (T1.1.2 decision; no re-render on theme change).
  - Per-book "Original colors" switch.
  - Warm filter: an overlay with `mix-blend-mode: multiply`, intensity 0–50%, optional schedule.
  - Extra dim overlay.
  - When the theme changes, the cache is invalidated progressively: visible pages re-render first.
  - Acceptance: ⚡ `theme-switch` ≤ 200 ms to visible pages re-colored; `scroll-1000` budgets hold in the Night theme.

- [x] **T1.1.7 Trim margins** 🧪 (split 2026-11-19; all done)
  - [x] **T1.1.7a** auto trim: ink-box scan in a worker, odd/even crops cached in Book, applied in layout
    - _Done 2026-11-19 · 19bfd91 · "Trim margins (this book)" in Appearance; 160 px renders scanned in a worker, crops from 10th/90th percentiles per page parity, applied after 8 pages and refined only on > 0.5% change; boxes saved in Book.contentBoxes._
  - [x] **T1.1.7b** manual trim: drag the crop edges once for the whole book
    - _Done 2026-11-19 · 1c75068 · "Adjust trim…" shows the page whole at fit-page with four draggable (and arrow-key nudgeable) edges; Done saves page.manualCrop + trimMargins "manual" for the book; Esc cancels; the previous view is restored._
  - For each page, compute the content bounding box from its low-res render (scan for non-background pixels in a worker). Cache it in `Book`.
  - Apply it as a crop in layout.
  - Settings: off / auto / manual (drag the crop edges once for the whole book).
  - Acceptance: the synthetic book with wide margins is shown cropped; unit tests cover the bbox scan.

- [x] **T1.1.8a Open the current tab's PDF from the toolbar** (split out of T1.1.8 and done early: the user's first request)
  - _Done 2026-11-18 · dfcedd9 · Opens web and local PDFs; explains blocked cases with one-click fixes. Chrome's fetch() rejects file://, so local files are read with XHR (whole)._
  - Toolbar click opens `viewer.html?file=<tab URL>` in a new tab next to the PDF (the PDF tab stays, keeping `activeTab`'s read grant for its site).
  - Manifest: `activeTab`, `host_permissions: ["file:///*"]` (user-approved), `optional_host_permissions: ["<all_urls>"]` (asked per site at runtime only).
  - When a URL can't be read, `Platform.urlAccess` says why: local file access off → card with "Open extension settings" + "Try again"; a site blocking cross-origin reads → "Allow access to <site>" (one-site permission request).
  - Acceptance: e2e opens a web PDF and a local PDF in the extension, and shows both cards.

- [x] **T1.1.8b Library + drag-and-drop**
  - _Done 2026-11-19 · 58c6c02 · Recent books with themed thumbnails and "p. X of N"; reopen through saved handles (picker/drop handles, web URLs, and file:// URLs in the extension), else a calm "choose it again"; Library button in the book bar; drop a PDF anywhere._

- [x] **T1.1.8 Extension integration** (done as T1.1.8a + T1.1.8b)
  - _Closed 2026-11-19 · 0a08759 · The user chose not to add automatic PDF redirects (declarativeNetRequest + all-sites host access): PDFs open in the reader from the toolbar button. No DNR rules, no per-site opt-out needed._
  - Spec: §13.1.
  - **Manifest:**
    - permissions: `storage`, `unlimitedStorage`, `declarativeNetRequest`
    - host permissions
    - `content_security_policy.extension_pages` must allow `'wasm-unsafe-eval'` (PDF.js decoders, hash-wasm)
    - `viewer.html` listed in `web_accessible_resources`
  - **Redirecting PDFs:**
    - a DNR rule redirects top-level `*.pdf` navigations to `viewer.html?file=<url>`
    - also match `Content-Type: application/pdf` via DNR `responseHeaders` conditions where Chrome supports them; otherwise a toolbar action "Open in Reader"
    - per-site opt-out
  - **PDF.js worker:** `GlobalWorkerOptions.workerSrc` points to the bundled worker via `chrome.runtime.getURL`.
  - **Local files:**
    - detect `file://` access with `chrome.extension.isAllowedFileSchemeAccess()` and show a one-time help card if it's off
    - "Open file…" and drag-and-drop work in the viewer
  - **Library page:** recent books with thumbnails. File System Access handles are stored in IndexedDB; on reopen, permission is re-requested with one click.
  - Acceptance (manual + e2e): a web PDF link, a local `file://` PDF and a dragged-in file all open in the viewer; the Library reopens a book after a browser restart.

## Phase 1.2 — Equation engine

- [x] **T1.2.0 Label OCR for scanned books** 🧪 (added 2026-11-18, user-approved dependency)
  - _Done 2026-11-18 · 7a880a0 · 98/98 labels of the private chapter found and named (84 from the text layer, 14 by OCR, 0 guessed). Synthetic goldens pass with half the text evidence hidden. OCR verified in both hosts under the MV3 CSP, no network._
  - Spec: §3.2 step 6, `docs/ocr-feasibility.md`.
  - `core/equations`: label-blob detection in a page bitmap, grayscale/crop/PGM helpers, label parsing and `nameLabels` (text layer → OCR → numbering sequence, with confidence), the `LabelOcr` contract.
  - `reader-ui/ocr`: tesseract.js adapter (lazy, own worker, digits-only charset, single-line mode); assets bundled under `ocr/` by a Vite plugin in both apps (~6 MB, fetched for scanned books only).
  - Acceptance: synthetic golden (`scripts/label-ocr-golden.test.ts`) and private golden (`scripts/private-fixtures/label-pipeline.test.ts`) name every label with no extras; e2e runs OCR in the web harness and the extension with no requests leaving the page's origin.

- [x] **T1.2.1 Line builder** 🧪
  - _Done 2026-11-19 · cc6d900 · Every synthetic label is one exact `(label)` segment on its side; all references found; all 84 clean labels of the private chapter found. OCR text boxes sit up to ~10 pt off the ink, so scan goldens compare segment centers._
  - Spec: §3.2 step 1. `core/equations/lines.ts` merges PDF.js text items into lines (baseline tolerance 0.3 × font height) and joins split runs.
  - Acceptance: unit tests with recorded text-item JSON from synthetic and private fixtures.

- [x] **T1.2.2 Label detector + style learner** 🧪
  - _Done 2026-11-19 · bbda1e6 · Synthetic: exactly the expected labels in all fixtures incl. the 1,000-page book (2,000 labels, 3 s), no distractors. Private chapter: 92/92 from text (84 clean + 8 garbled recovered), 0 false positives; the 6 labels missing from the OCR layer are for the image+OCR path (T1.2.0) in the indexer._
  - Spec: §3.2 steps 2–3 and 6. Includes the regex, the margin/gap rules, dominant-style learning after about 20 pages, and OCR-garbled label recovery for scans.
  - For scans, wire in T1.2.0: the learned label column gives `findLabelBlobs` its text edge; blobs without a clean text label go to `LabelOcr`; names come from `nameLabels`.
  - Acceptance:
    - synthetic golden tests reach 100% recall with no false positives on distractors
    - private golden (if present): every `clean` label found, `garbled` labels recovered, no false positives on `coveredPages`

- [x] **T1.2.3 Equation bbox expansion** 🧪
  - _Done 2026-11-19 · ccb019d · Text boxes: every synthetic equation within 4 pt (incl. 2,000 in the long book). Scans need ink: text-only boxes reached 26/92 IoU ≥ 0.8 on the private chapter, ink-based boxes (`inkEquationBox`) 92/98 (94%)._
  - Spec: §3.2 step 4. Prose-line detection, gap rule, multi-line equations.
  - Acceptance: synthetic bboxes are within 4 pt of the expected boxes.

- [x] **T1.2.4 Reference parser** 🧪
  - _Done 2026-11-19 · d9d4a8a · Every §3.3 form and exclusion unit-tested; on PDF.js text, exactly the expected references in every fixture (1,960 in the long book), links only for existing labels. Found: justified lines squeeze spaces ("followingEq. (3.1)"), and one fixture recorded "(3.2) and (3.4)" as two references (fixed in the generator)._
  - Spec: §3.3. All reference forms, ranges, exclusion words; returns link spans with page-space rects.
  - Acceptance: tests cover every form and exclusion listed in the spec.

- [x] **T1.2.5 Progressive indexer worker** 🧪⚡ (split 2026-11-19; all done)
  - [x] **T1.2.5a** indexer worker for digital books: text → labels, boxes, references; outward from the current page; batched writes; jump reprioritizes; cancel on close; ⚡ index-nearby
    - _Done 2026-11-19 · 3e41ef9 · index-nearby 192 ms (budget 1 s), 0 long tasks; a complete index of the current version loads from IndexedDB on reopen._
  - [x] **T1.2.5b** scanned books: blobs + label OCR + ink boxes in the indexer; private golden ≥95% recall, ≥90% boxes
    - _Done 2026-11-19 · 3e99ec1 · Private chapter: recall 98/98 (incl. the 6 labels missing from the OCR layer), boxes 92/98 IoU ≥ 0.8, 0 false positives, 14 OCR runs. Browser e2e finds (2.40) (absent from the text layer) on the real book._
  - Spec: §3.5.
  - A dedicated worker indexes from the current page outward and writes to `equationIndex` in batches. It reprioritizes when the user jumps, is cancelled when the book closes, and stores `indexVersion`.
  - Acceptance:
    - ⚡ `index-nearby`: links for the current chapter are available in ≤ 1 s
    - no main-thread long task over 50 ms while indexing runs
    - the private golden tests meet ≥95% label recall and ≥90% bbox accuracy (IoU ≥ 0.8) 👤
    - ✅ Resolved: image-based label detection + label OCR (T1.2.0, T1.2.5b) — recall measured over ALL labels, 98/98.
    - Measured 2026-11-18 (`docs/ocr-feasibility.md`): pixel label detection found 98/98 with 0 false positives; label-crop OCR (tesseract.js) named 98/98 correctly at ~7 ms/label on PC (~30–50 ms estimated on the tablet). Full-page OCR (~2 s/page on PC) is not viable on the tablet. The user approved label OCR (2026-11-18), built in T1.2.0: 98/98 on the private chapter, so the ≥95% target applies to all labels, including those missing from the text layer.

- [x] **T1.2.6 Link hotspots, Equations sidebar, Ctrl+E**
  - _Done 2026-11-19 · 949a85f · Acceptance e2e: Ctrl+E → 4.43 → Enter lands on p. 142 of the long book. Links resolve duplicates to the closest definition before them; until equation windows (T1.3.2) a link click and Shift+Enter jump to the equation._
  - Spec: §3.3, §13.2.
  - Hotspot `<a>` overlays on visible pages only, built from the index (no full text layer).
  - Equations sidebar: virtualized list with search.
  - `Ctrl+E` palette: type `3.6`; `Enter` jumps, `Shift+Enter` opens the window.
  - Acceptance: e2e test — Ctrl+E, type `4.43`, Enter, and the view is on the right page.

## Phase 1.3 — Equation windows & notes

- [x] **T1.3.1 Equation crop renderer** 🧪⚡
  - _Done 2026-11-19 · eed5dfd · eq-popup 2–6 ms from the hover delay to the crop on screen (budget 100 ms), thanks to crop prefetch for references around the reader. Includes the hover preview itself; pinning/dragging is T1.3.2._
  - Spec: §3.5.
  - Renders a crop at 2–3× scale in the current theme's colors, cached per label and theme.
  - Prefetches crops for references on visible pages (priority 4 in the scheduler).
  - Acceptance: ⚡ `eq-popup` ≤ 100 ms from hover-delay end to visible.

- [x] **T1.3.2 Window manager**
  - _Done 2026-11-19 · f76589a · A reference click now pins (no longer jumps); the window's "Go to" jumps. Windows are journaled to localStorage on every change and saved to `Workspace` after 400 ms. Found: crops in open windows kept the old colors after a live theme switch (constant filter url) → redraw keyed on the matrix._
  - Hover preview (configurable delay, default 300 ms); click pins it.
  - Pinned windows can be dragged and resized, are clamped to the viewport, and have a z-order. `Esc` closes the topmost one.
  - There's a maximum number of pinned windows; when it's exceeded, the oldest closes.
  - Positions are saved in `Workspace`.
  - Acceptance: e2e test — pin 3 windows, reload, and all 3 are restored.

- [x] **T1.3.3 Crop adjust, overrides, manual add** 🧪
  - _Done 2026-11-23 · 66c8edf · e2e: a crop narrowed by 20 pt is still narrowed after the index is wiped and rebuilt; Reset restores it. Manual add draws a box on the page, the label is validated, and the new equation is pinned, linked and counted. Edges also move with arrow keys (Shift: 5 pt)._
  - Edge handles on the crop write to `equationOverrides`.
  - "Add equation manually": draw a box and type the label.
  - Overrides take precedence over the index.
  - Acceptance: an adjusted crop persists and survives re-indexing.

- [x] **T1.3.4 Text notes**
  - _Done 2026-11-23 · 351e3dc · e2e: a note typed and closed before the 500 ms autosave is there on reopen; an edit followed by an immediate reload is listed in the Notes tab (journal recovery). Phase 1.3 complete._
  - A plain textarea per equation, autosaved (debounced 500 ms; also flushed on blur and when the window closes).
  - Notes sidebar tab: all notes for the book, sortable by label or by date.
  - Acceptance: e2e test — type a note, close the window, reopen it, and the text is there.

## Phase 1.4 — Split view & markers

- [x] **T1.4.1 Pane manager**
  - _Done 2026-11-23 · 0543c5a · ⚡ scroll-split-2: p95 16.7 ms, 0 long tasks while two panes scroll together, heap 9 MB. Switching to 2 panes takes ~55 ms to its first frame in headless Chrome (software GPU), reported not budgeted: Playwright input waits for that frame inside the click task, which showed up as a 61 ms "long task" with no script running (traced). Layout persists across reloads with T1.4.4._
  - Spec: §2 "Built in v1", §13.2.
  - A generic `DocumentView` interface; `PdfView` is the v1 implementation.
  - Layouts: `1`, `2h`, `2v`, `4`, with draggable dividers.
  - The focused pane is highlighted; all panes share one `PDFDocumentProxy` and the render cache.
  - Acceptance: ⚡ `scroll-split-2`: two panes scrolling stay within budgets; total cache memory stays within budget.

- [x] **T1.4.2 Jump history & Return** 🧪
  - _Done 2026-11-24 · 11bdf43 · 9 unit tests over every transition; e2e: Return flips between the scrolled place and a typed-page jump, Alt+←/→ walk the history, each pane keeps its own. The ↩ Return button sits in the toolbar until the marker bar (T1.4.3)._
  - Spec: §6.
  - A pure state machine in `core/navigation/history.ts`, one per pane:
    - `jump(from, to)`, `return()`, `forward()`
    - the rules for what counts as a jump
    - Return toggles between the two positions
  - Acceptance: unit tests cover all transitions; `Alt+Backspace` and `Alt+←/→` are wired up.

- [x] **T1.4.3 Markers** 🧪⚡
  - _Done 2026-11-24 · 139d3d6 · ⚡ marker-jump: usable 12–17 ms, sharp ~190 ms (budgets 100/300). e2e: marker → jump away → marker → Return lands on the exact scrollTop, and flips back. Found and fixed: markers added in quick succession shared a color; and read-then-write IndexedDB transactions (marker edits/deletes, crop fixes) were lost by a reload right after the action → single-request writes (`putKnown`/`deleteKnown`)._
  - `Alt+M` creates a marker (auto name, color); the marker bar shows chips; `Alt+1…9` jumps.
  - Markers sidebar: rename, recolor, reorder (drag), delete.
  - Marker pages and the Return point are pre-rendered at low res.
  - Acceptance: ⚡ `marker-jump` ≤ 100 ms to a usable view and ≤ 300 ms sharp. E2E test: marker → jump away → Return lands at the exact scroll position.

- [x] **T1.4.4 Workspace restore**
  - _Done 2026-11-24 · 62fbc31 · e2e: 2 panes (moved divider, different places, pane 2 focused) + 2 windows → reload → scroll offsets, divider, focus, page number and window boxes identical; a layout change survives an immediate reload. Found: a save before the restore was applied overwrote the saved workspace with the default one (seen under React StrictMode) → saving starts only once the restore is applied. Phase 1.4 complete._
  - Save the layout, each pane's position and the open equation windows; restore on open.
  - Acceptance: e2e test — set up 2 panes and 2 windows, reload, and everything is identical.

## Phase 1.5 — Page ink

- [x] **T1.5.1 Ink codec** 🧪
  - Spec: §5.1.
  - Coordinates quantized to 1/10 pt in page space, delta-encoded into `Int16Array` (with an escape code for large deltas), pressure as `Uint8`.
  - Ramer–Douglas–Peucker simplification at 0.3 pt.
  - Acceptance:
    - property tests (fast-check): decode(encode(x)) stays within the quantization error
    - simplified strokes stay within the tolerance
    - average ≤ 6 bytes per point
  - _Done 2026-11-26 · 0280d8c · 27 tests, 8 of them fast-check properties: round trip within 0.05 pt and 1/510 pressure, RDP within tolerance, ≤ 6 bytes/point on handwriting (5.27 on a synthetic page, with 82% of points thinned away), corrupt or truncated data always throws `InkCodecError`. The stroke header is 4 bytes, so 2-point dashes cost 7 bytes/point._

- [x] **T1.5.2 Stroke model & editing** 🧪
  - Stroke = {palette slot, tool, width, bbox, points}.
  - A per-page uniform grid spatial index; stroke-eraser hit test; undo/redo stack per page.
  - Acceptance: unit tests; erasing on a page with 10k strokes is ≤ 2 ms per pointer move (micro-bench).
  - _Done 2026-11-26 · 1521a99 · 17 tests. Eraser hits match a brute-force scan (property test), and undo restores the page exactly. Micro-bench: 10k letter-sized strokes, a 400-move eraser sweep, median and p95 both ≤ 2 ms per move. Model, grid and undo are in core/ink; the UI wiring comes in T1.5.3/T1.5.4._

- [x] **T1.5.3 Input layer**
  - Spec: §5.3.
  - Pointer Events with `getCoalescedEvents()` and `getPredictedEvents()`.
  - Input modes:
    - PC: the `D` toggle switches the mouse to drawing; a Windows pen draws automatically
    - tablet: pen draws, touch scrolls
  - The pen's barrel button and eraser end erase.
  - `touch-action` is managed so the browser's own gestures don't interfere.
  - Acceptance: manual test with a mouse and (if available) a pen; unit tests for mode resolution.
  - _Done 2026-11-30 · b1ef624 · Core `resolvePointerAction` (8 tests). `InkController` per book + `InkInput` per pane: coalesced samples to page space, eraser sweeps, undo/redo on the last edited page. Stylus `touchstart` is prevented so pens write while fingers scroll natively. e2e drives mouse (D toggle), pen and barrel-erase through CDP. Strokes aren't drawn until T1.5.4; S Pen check on the tablet is pending._

- [x] **T1.5.4 Ink rendering** ⚡
  - Spec: §5.2.
  - Dry canvas per visible page; one `desynchronized` wet canvas; `perfect-freehand` outlines.
  - Palette slots are resolved through the theme. Highlighter blend: `multiply` on light themes, `screen` on dark ones.
  - Ink is baked into cached page bitmaps.
  - Acceptance: ⚡ `ink-latency` (synthetic pointer events) shows no frame over budget; ⚡ `scroll-1000-inked` (200 inked pages) holds the scroll budgets.
  - _Done 2026-11-30 · 097adb2 · Core `strokeOutline` (perfect-freehand) + Path2D cache; ink baked into the page canvas and detail overlay after the page bitmap; wet layer per pane drawn in the pointer handler; highlighter multiply/screen by theme. ⚡ ink-latency p95 16.7 ms, 0 dropped frames, 0 long tasks; scroll-1000 and theme-switch unchanged. `scroll-1000-inked` moved to T1.5.5 (needs ink loaded from storage)._

- [x] **T1.5.5 Ink persistence** 🧪
  - Spec: §5.1.
  - One `PageInk` record per page.
  - Ink is loaded when a page becomes visible and unloaded when it leaves.
  - Writes are debounced 1 s and flushed when the page leaves the view or the tab is hidden (`visibilitychange`).
  - Acceptance: e2e test — draw, reload immediately, and the stroke is there. Storage for the synthetic stress book is ≤ 20 MB. ⚡ `scroll-1000-inked` (200 inked pages, from T1.5.4) holds the scroll budgets.
  - _Done 2026-12-01 · a317bfa · Per-page records, load on show / drop on hide, 1 s debounced saves plus a synchronous localStorage journal. Surprise: a permanent `destroyed` flag broke everything under StrictMode's remount (now `close()`). Dense 1,000-page book ≈ 7.6 MB. ⚡ scroll-1000-inked p95 16.8 ms, 0 long tasks._

- [x] **T1.5.6 Ink toolbar & presets**
  - Pen, highlighter, eraser, 4 palette slots, 2 widths, undo/redo.
  - Toolbar side follows the handedness setting.
  - _Done 2026-12-01 · 58be272 · Docked vertical strip (header "Ink" button or D shows it): mouse-draw toggle, pen/highlighter/eraser, 4 theme colors, thin/thick, undo/redo. Color and width chosen apart; tool, colors and widths remembered per viewer. Highlighter-multiply e2e moved here._

## Phase 1.6 — Tablet browser check 👤

- [ ] **T1.6.1** Serve `web-harness` over the LAN (`vite --host`). The user opens it in Chrome on the Galaxy Tab S6 Lite.
  - Run the bench scenarios manually (an on-screen "Run bench" button that posts results to the dev server).
  - Test S Pen latency against Samsung Notes subjectively.
  - Record results in `docs/tablet-check.md`.
  - Any budget miss gets a new task here, or a note to use the native-renderer fallback in v2.

## Phase 1.7 — Customization, export & release

- [x] **T1.7.1 Settings screen** — Spec: §10.3. Every option is listed, previews live, and has "this book / global" scope toggles.
  - _Done 2026-12-04 · fbda30c · Drawn from a catalog in core (`settings/catalog.ts`) that a test checks against the defaults and validation rules: every setting is on the screen or listed with the reason it isn't. Opened from Appearance › All settings…_
- [x] **T1.7.2 Page layout modes** 🧪 — Horizontal page-turn, single page, two-page spread with a cover offset. Layout math lives in `core/layout`. (Split 2026-12-03.)
  - [x] **T1.7.2a Spread layout math** 🧪: rows of two pages (`spread`: 1–2, 3–4…; `spread-cover`: the cover alone, then 2–3…), centered on the fold; visible range, place and scroll by row; fit-width for two pages.
    - _Done 2026-12-03 · c43b65a · Backward compatible: without a spread every row is one page and the old tests pass unchanged._
  - [x] **T1.7.2b Spreads in the page view**: `PageScroller` places pages by `xs` around the center line; Appearance › Pages: one page / two pages / two pages with the cover alone (`page.spread`, per book); fit-width fits a pair; e2e; bench scroll scenarios stay green.
    - _Done 2026-12-03 · 7a282de · Bug found: overscan (visible ± 1 page) could mount only the left half of a row; ranges now grow to whole rows (`wholeRows`). Bench scroll-1000 16.7, scroll-split-2 16.7, scroll-folder-split 16.8 ms p95._
  - [x] **T1.7.2c Page-turn and single page** (`page.layout`: horizontal / single): one page (or spread) per screen, turned by swipe, arrow keys or a tap at the edge, the next one pre-rendered.
    - _Done 2026-12-03 · 9f46b77 · Rows snap with CSS scroll snapping (native scrolling stays); PageUp/PageDown/Space turn exactly one row in both modes, ←/→ and a sideways swipe in page-turn mode, with a short slide. No tap-at-the-edge turn: a tap there lands on equation links and ink. The next row is already mounted (visible ± 1)._
- [x] **T1.7.3 Comfort features** — Focus mode (auto-hide toolbars), reduce motion, UI scale 90–150%, density, optional 20-20-20 reminder.
  - _Done 2026-12-03 · bdf3496 · Scale, density and reduce motion were applied already (apply-theme); this adds their controls (Appearance › Comfort), focus mode and the reminder. Bug found: wrapping the bars broke the tablet's bottom marker bar; the wrapper is `display: contents` outside focus mode._
- [x] **T1.7.4 Shortcut registry** 🧪 — One registry for all shortcuts, with remapping UI, conflict detection, and a `?` help overlay.
  - _Done 2026-12-03 · 9b4f99f · Registry in core (`input/shortcuts.ts`); handlers read a live remapped list, so a change applies at once. Multi-key and browser shortcuts are fixed (shown, not remappable); the mouse draw key stays the `ink.drawToggleKey` setting._
- [x] **T1.7.5 Bundle export/import** 🧪 (done 2026-12-03 as T2.6.1a–c: the extension shares the start screen's Export/Import)
  - Spec: §8.
  - `.bookdata` format: gzip-compressed JSON with `formatVersion`; PDFs optional. Merge is last-write-wins per record, with tombstones.
  - Acceptance: round-trip tests produce identical data. Merging two diverged copies gives the expected result (table-driven tests). Bundles that have v2 folder and notebook records are kept as-is, not dropped.
- [ ] **T1.7.6 Release** — Icons, store listing, `CHANGELOG.md`, version `1.0.0`, unlisted Web Store upload 👤.

### 🚦 v1 stable gate
Spec: §11 "v1 stable gate". **Do not start v2 tasks until the user confirms the gate is passed.**

---

# v2 — Android app (Galaxy Tab S6 Lite)

v2 tasks are coarser on purpose. Refine each phase into `T2.x.y` tasks (same format as above) when it starts, based on what was learned in v1 and in `docs/tablet-check.md`.

> **2026-11-26: the user asked to focus on the Android version now**, before the v1 gate (T1.5.3–T1.5.4 and Phase 1.7 are still open). See `docs/decisions.md` "v2 started before the v1 gate".

- [x] **2.1 Capacitor shell**
  - [x] **T2.1.1 Shell + Android Platform** 🧪
    - `apps/android`: Capacitor 8 app around `ReaderApp` (same bundle as the web harness, CSP with `'wasm-unsafe-eval'`).
    - `createAndroidPlatform`:
      - the web platform (picker, ranges, save/share)
      - books copied into app storage (OPFS) so the Library reopens them (replaced by in-place reads in T2.1.2)
      - "Open with" / share intents through the `ReaderNative` plugin
      - keep-screen-on (FLAG_KEEP_SCREEN_ON)
    - `Platform.onIncomingFile` (new, optional); ReaderApp opens files it delivers.
    - Acceptance: unit tests for the store and the platform; `pnpm build:android` builds a debug APK.
    - _Done 2026-11-26 · c02b0cb · 9 tests. The APK build needs JDK 21 (Capacitor 8); with JDK 17 it stops at `invalid source release: 21`. Set `READER_JDK` to a JDK 21 home. Everything else resolves, and Gradle installs SDK platform 36 itself._
  - [x] **T2.1.2 Books read in place + device check** 🧪
    - No copies: a persistable read permission on the picked file, range reads through a WebView request handler (`DocRangeHandler`), system-bar insets.
    - Acceptance: on the Tab S6 Lite, open via the picker, reopen from the Library after a restart, "Open with"; the app's storage doesn't grow with the book.
    - _Done 2026-11-26 · d5ecad6 · 10 unit tests. On the device (SM-P625, Android 15) the open, reopen and "Open with" paths work; app storage stays ~1.9 MB. Found and fixed: the WebView applies Range itself (double skip), and the status bar overlapped the toolbar. Fling p95 is 50 ms, so 2.2 must improve raster. Taps on references do nothing (hover-only preview), also for 2.2. OCR on a real scan is still to check with the user's book._
  - Add `apps/android` and implement the Android `Platform` adapter.
  - Opening books:
    - intent filter for `application/pdf`
    - SAF file picker
    - copy the file into app storage, deduplicated by hash
  - Allow `'wasm-unsafe-eval'` in the WebView CSP.
- [ ] **2.2 Tablet UX**
  - [x] **T2.2.1 Equations by touch** 🧪
    - Tap a reference → bottom sheet: the equation enlarged to the sheet's width (sharp), its note, Go to / Pin / expand / close; swipe down closes, swipe up expands, Esc closes.
    - Hover previews only for a mouse or a hovering pen. Finger targets ~44 px tall.
    - Acceptance: e2e on an emulated tablet (tap, no stray preview, swipe, Pin → floating window); checked on the Tab S6 Lite.
    - _Done 2026-11-26 · 9af3c9c · Found and fixed a v1 bug on the device: opening a book over another (drop, "Open with"), or a jump followed by Library, saved page 1. A torn-down view reads scroll 0 and width 0, so PageScroller now keeps its last attached position and skips 0×0 relayouts (2 e2e tests). BookView is keyed per book. Crops may render past 2× DPR when enlarged (MAX_ZOOMED_CROP_DPR = 4)._
  - [x] **T2.2.2 Touch toolbar**: one row in portrait (title ellipsis), large ↩ Return and marker chips within thumb reach.
    - _Done 2026-11-26 · fd71b94 · CSS only, under `(pointer: coarse)`: 40 px controls, zoom ± hidden (pinch), equation count hidden below 900 px, marker bar moved to the bottom (flex `order`) with a 44 px Return. The title is one line with an ellipsis everywhere. The toolbar fits one row on the Tab S6 Lite in portrait (pages gained ~150 px). No overflow menu needed yet. e2e on the emulated tablet._
  - [ ] **T2.2.3 Pinch zoom + fling smoothness on the device** ⚡: verify the pinch; p95 frame ≤ 22 ms on flings (now 50 ms). Split:
    - [x] **T2.2.3a Pinch + main-thread fixes** ⚡
      - _Done 2026-11-30 · 83d360d · Measured on the Tab S6 Lite. **Pinch:** CSS `scale` on the content while fingers move, one relayout on release (anchor follows native two-finger pan); tablet whole-page cap 6 MP (`MAX_PAGE_PIXELS`), detail render covers the rest; worst release frame 150–1500 ms → 33–100 ms. **Forced layouts** from the sharpness fix (scroll offsets read between DOM writes, per slot) caused nine 54 ms long tasks per landscape fling run; one viewport snapshot per update. **Landscape fling** p95 33–50 → 16.8 ms. Very-fast fling preview at ¼ scale. Device scripts swipe along the current orientation._
    - [ ] **T2.2.3b Portrait fling ≤ 22 ms p95** ⚡: now 33–50 ms. No long tasks; the cost is spread: PDF.js worker ~60% busy, main thread ~46% (PDF.js messages, bitmap transfer/close, drawImage), GPU ~25% (uploads). Portrait crosses ~1.7× more pages/s than landscape. Ideas: canvas pooling, `bitmaprenderer` zero-copy (needs the filter elsewhere: CSS `url()` filters don't render on canvases in this WebView), skip renders above a speed.
  - [x] **T2.2.4 Keep screen on while reading, rotation lock, extra dim.**
    - _Done 2026-11-30 · 48dd487 · `Platform.keepAwake` existed but was never called: now held while a book is open, released after N idle minutes (`ui.keepScreenOnMinutes`, default 10, core `KeepAwakePolicy`). Rotation lock via a new optional `Platform.setOrientation` (Android only; browsers can lock only in fullscreen) and `ui.orientation`. Extra dim already done in T1.1.6b. Appearance → Screen. Native rotation not yet checked on the tablet (unavailable)._
  - [x] **T2.2.6 Marker management** (user request 2026-11-27, done before T2.2.5 at the user's request): from the chip itself (long-press, right-click, Shift+F10): rename, marker color, a separate dot color, delete with Undo.
    - Acceptance: e2e for menu recolor/dot/rename/delete/Undo, all surviving an immediate reload; dot color in the sidebar list too.
    - _Done 2026-11-27 · fa67939 · `Marker.dotSlot` is optional (older records: the dot follows the marker color), so no schema version. Found a data-loss bug: a delete queued behind other marker writes (rename, Undo) was lost on an immediate reload; marker writes now go through a synchronous journal (`marker-journal.ts`) replayed on load._
  - [x] **T2.2.5 Page text quality** (user request 2026-11-27): page image brightness/contrast/gamma (§10.1, never wired), optional sharpening for scans, bundled standard fonts (`useSystemFonts: false`).
    - Acceptance: one GPU filter chain (no CPU pixel work); cached crops key on the whole chain; per-book sliders in Appearance; bench green.
    - _Done 2026-11-27 · bb0ad2e · One SVG chain (feConvolveMatrix → feColorMatrix → feComponentTransfer → theme feColorMatrix) built from core `pageFilterSpec`; its key replaces the matrix key for cached crops. Per-book sliders: Darken text (gamma 1–2.5), Contrast, Brightness, Sharpen (scans). Library thumbnails keep the theme only. `useSystemFonts: false`. Bench unchanged._
  - [x] **T2.2.7 Printed page numbers in equation lists** (user request 2026-11-27): equation search/list, windows and references show the book's printed page numbers, not the PDF index.
    - _Done 2026-11-27 · 4669750 · Sources: a per-book manual "Book page 1 is PDF page N" (Appearance), else the PDF's page labels, else an offset voted from bare numbers in the top/bottom 10% of 12 sampled pages (≥3 agreeing, ≥ half of the pages with a number). Pages before printed 1 read "PDF p. N". Applies to equation search, list, popup, sheet, windows, notes, the markers list and new marker names. The toolbar page box still uses PDF numbers. Contents had no page numbers to align with; its titles are unchanged._
  - [x] **T2.2.11 Tablet tap gestures** 🧪 (added 2026-12-04: the `input.gestures` settings existed but did nothing): two-finger tap and three-finger tap on the pages run their setting's action (undo ink, redo, Return, focus mode on/off, nothing); listed in Settings › Gestures.
    - _Done 2026-12-04 · 0e23ef0 · Recognizer in core (`input/tap-gesture.ts`: fingers land within 150 ms, move under 12 px, lift within 350 ms). Watched with passive capture listeners, so scrolling and pinch are untouched. Saw one full-run flake in markers.spec ("quick succession"); it passes alone and in the next full run._
  - [x] **T2.2.10 Equation link hint** (user request 2026-12-01): an option so links show they're interactive when the page stops moving, without pulling attention.
    - _Done 2026-12-01 · 66998f5 · `equations.linkHint`: settle (default: a soft accent tint for 1.4 s after scrolling stops), always (faint underline), off. CSS on one scroller attribute; checked on the tablet._
  - [x] **T2.2.9 Equation hotspots on the right place** (user report 2026-12-01: "positioned wrong on the tablet").
    - _Done 2026-12-01 · 2ed6ee0 · Text positions now go through the page viewport (box origin + rotation): in PDFs whose page box doesn't start at (0, 0) every hotspot and crop was shifted by that offset. INDEX_VERSION 3 rebuilds stored indexes. Hotspots also rebuild when measured page sizes replace the estimate. e2e with an offset page box._
  - [x] **T2.2.8 Numbered chapters in Contents** (user request 2026-11-27): "1 - Introduction", "2 - Statistical Learning".
    - _Done 2026-11-27 · 38b710d · Core `numberChapters`: top-level entries (or the chapters inside "Part …" entries) numbered in order, shown as "1 – Introduction". Front/back matter (English and Portuguese names, appendices) stays unnumbered; titles already numbered are left alone and set the count. Display only: outline titles and destinations are unchanged._
  - Bottom-sheet equation windows, floating marker bar with a large ↩ Return, pinch zoom.
  - Keep screen on, rotation lock, extra dim, gestures.
  - Re-run all budgets on the device.
- [ ] **2.3 S Pen**
  - [x] **T2.3.1 Pen on the device + hover cursor** 🧪: pen-only drawing and side-button eraser checked on the Tab S6 Lite; a hovering pen shows where it will write (dot in the stroke's color and width) or the eraser's reach (side button held).
    - _Done 2026-12-01 · daa1dea · **Found on the device:** pens didn't write at all in the Android WebView. The stylus touch became a scroll and cancelled the stroke, because the stylus check used `Touch.touchType`, which only Safari has. Now the pen's pointerdown (fired first) marks the next touchstart to prevent. Checked with `adb shell input stylus`: the pen writes without scrolling, fingers still scroll, and ink survives an app restart. The side button and hover can't be injected through adb, so they're for the user to try with the S Pen. Hover cursor: e2e (CDP pen hover). ink-latency unchanged (16.7 ms)._
  - [x] **T2.3.2 Handwritten equation notes**: S Pen ink in the equation window/sheet note (`EquationNote.ink`, already in the schema), reusing the ink engine.
    - _Done 2026-12-01 · 464ff73 · "Write by hand" pad under the note (window and sheet): pens and the mouse write, fingers scroll; toolbar tools, theme colors and its own Undo. Saved like typed notes (second NoteSaver journal, then `saveInk`); listed in Notes. e2e: write, immediate reload, list, erase, undo, erase-and-reload. Checked on the Tab S6 Lite with an injected stylus in the bottom sheet._
  - [ ] **T2.3.3 Full-rate stylus input + latency** 👤: check coalesced sample rate in the WebView while writing; compare latency with Samsung Notes (needs the user writing on the tablet).
- [x] **2.4 Study folders**
  - Spec: §9.1–9.2.
  - [x] **T2.4.1 Folder data model** 🧪: Dexie version 2 adds `folders`, `folderItems`, `notebooks`, `notebookPages`, `storedFiles`; repositories; migration test.
    - _Done 2026-12-01 · edae3ea · New tables only (v1 rows need no upgrade). `FolderItem` is the single source of folder membership and order (`Book.folderIds` stays unused). Deleting a folder tombstones it and its items, never the books. Stored files are deduplicated by hash. Folder colors are palette slots. Upgraded the tablet's real database in place: v1 data intact._
  - [x] **T2.4.2 Folder home**: folder cards on the start screen (name, color, item count, last opened); create, rename, recolor, delete; inside a folder, the Files tab lists its books, which open in the reader; add books already in the library.
    - _Done 2026-12-01 · 59d368b · Cards above Recent books, "+ New folder" (name + theme color) opens the new folder. Folder view: books (open, remove), "Add books from library" (several at once), Edit, Delete (asks; books stay). The open folder survives opening a book, so "Library" returns to it. Tabs come with their content (T2.4.4/T2.4.5). e2e covers the whole flow._
  - [x] **T2.4.3 Adding files**: "+" opens the system picker for several files; for each PDF ask keep in place / copy / move (user decision 2026-11-27); images and other files stored by hash; other files open in an external app. Split:
    - [x] **T2.4.3a Add PDFs (keep in place)** 🧪: `Platform.openFiles` (several at once; web: File System Access `multiple` or `<input multiple>`; Android: `ACTION_OPEN_DOCUMENT` + `EXTRA_ALLOW_MULTIPLE`), `registerBook` (library book without opening it), "Add PDFs…" in a folder with progress.
      - _Done 2026-12-01 · ca49702 · Checked on the Tab S6 Lite: the system picker multi-selects, both test books land in the folder, one opens from it through its kept access. Books already in the library are reused (fingerprint). Unreadable files are counted in one calm message; the rest still come in. New books read "Not opened yet"._
    - [x] **T2.4.3b Copy / Move PDFs** (Android): ask per add (keep in place = default / copy to app storage / move to `Documents/Reader/<folder>/`, verify, then delete the original, the one approved exception).
      - _Done 2026-12-01 · e8eada8 · Asked once per batch (KeepChoice; only where the host can copy/move, so never on the web). Copy: `files/books/<sha256>/<name>` (same bytes stored once). Move (Android 10+): MediaStore into Documents/Reader/<folder>, SHA-256 of the copy read back and compared, then the original deleted; on a mismatch the copy is removed and the original untouched; if the delete fails both are kept and the user is told. Checked on the Tab S6 Lite with throwaway synthetic files (hash of the moved file = fixture, original gone, both books open from the folder), then cleaned up. Found: the range handler refused `file:` URIs, now allowed only inside `files/books/`._
    - [x] **T2.4.3c Images and other files**: stored by hash (`storedFiles`), images in a simple zoomable viewer, other files opened with an external app.
      - Done 2026-12-01 (commit 8d790e0). Android: `files/files/<sha256>/`, "Open with" chooser via FileProvider; web: OPFS + save instead of open. No list thumbnails yet (memory budget); writing on images comes with 2.5. **Tablet check pending** (add a photo and a .py file, open both).
  - [x] **T2.4.4 Share → Add to folder…** (Android intent), plus Notebooks and Annotations tabs placeholders.
    - _Done 2026-12-01 · 3f10b9f · SEND / SEND_MULTIPLE (any file) → "Add to folder" sheet: pick a folder or make one; one shared PDF can just be read. Shared PDFs are copied (a share's access ends with the app). Tabs Files · Notebooks · Annotations (the last two say what's coming). **Found:** the folder screen re-rendered in a loop (thumbnail effect), fixed; auto trim lost its crop when the book closed before page 50, now saved when the crop changes. **Tablet check pending:** share a photo and a PDF from Files / Gallery._
  - [x] **T2.4.5 Annotations view**: every equation note, marker and inked page of the folder's books; filter by book or type; tap to jump.
    - _Done 2026-12-01 · 982c280 · Folder tab: rows by book and page, filters by book and type (with counts), virtualized. A row opens the book there as a jump (Return goes back); a note opens its equation's window. Page numbers here are the PDF's. Also: icon on the start screen's Updates button (user request)._
  - Dexie schema version 2 adds `folders`, `folderItems`, `notebooks`, `notebookPages`, `storedFiles`, with a migration test.
  - Folder home, items, multi-import, "Share → Add to folder", Annotations view.
  - **Adding a book asks** (user decision 2026-11-27): *Keep in place* (link, the default; books are read in place), *Copy to app storage*, or *Move*: copy into a visible device folder (e.g. `Documents/Reader/<folder>/`, reachable from the Files app), verify, then delete the original. Supersedes §9.2 "files are copied". The Move delete is the one explicit exception to "never modify the user's PDFs", by the user's approval.
- [x] **2.5 Notebooks + split screen**
  - Spec: §9.1, §9.3–9.4.
  - `NotebookView` implements `DocumentView` and reuses the ink engine.
  - Equation drag-in, snip tool, per-folder layout restore.
  - [x] **T2.5.1 Notebooks: pages and pen** 🧪: Notebooks tab in a folder (new with title + paper blank/lined/grid, open, rename, delete); a notebook opens full screen: virtualized A4 pages, the book's ink engine and toolbar (pens write, fingers scroll, the mouse writes), add a page, delete a page (asks); ink saved per page with the journal; the place is remembered.
    - Acceptance: core + storage unit tests (titles, zoom, page order, insert/remove, delete tombstones); e2e: create, write, immediate reload, undo, add/delete pages with ink following its page, ≤ 5 mounted pages in a 12-page notebook, rename, delete; all 4 themes.
    - _Done 2026-12-02 · 0a01c73 · Ruling is CSS (no pixels); an ink canvas only on inked pages. Ink keyed by page index, so deleting a page saves everything first and restarts the page view._
  - [x] **T2.5.2 Typed text on notebook pages**: tap with the text tool to place a text box (`NotebookPage.textBoxes`), type, move, delete; theme colors; saved like ink (journal + debounced write).
    - _Done 2026-12-03 · 8f33962 · A "Type text" tool (T icon) in the notebook's ink toolbar; boxes are textareas in page points × zoom, editable only with that tool, so the pen writes over text. React StrictMode's double mount closed a "close = no more changes" store: closing is a plain flush now._
  - [x] **T2.5.3 Split screen in a folder** ⚡: **Split** opens a book and a notebook side by side (portrait: top and bottom), draggable divider, double tap = 50/50, a picker per pane to swap in another folder item; both panes share one render budget; the folder remembers its last split (`Folder.lastLayout`).
    - _Done 2026-12-03 · 996bc8c · Bench `scroll-folder-split` p95 16.7 ms, 0 long tasks. The divider drags a guide line and resizes the panes once on release (a book relayout per frame would miss the frame budget). Keys go to the pane last touched (Ctrl+Z in the notebook undid the book's ink before). Book + book and book + annotations (§9.3) are not in this task._
  - [x] **T2.5.4 Equation drag-in**: drag an equation from its window or sheet onto a notebook page → an equation embed (crop rendered from the book, cached, plus a `(3.6) · p. 74` tag); tap the embed → the book pane jumps there.
    - _Done 2026-12-03 · 4639bf3 · A "page with an arrow" handle in the window/sheet (split only): drag it, or tap it to add at the notebook view's middle. Embeds draw from the book's render cache through a `SplitBridge`; away from their book they show the tag only. The text store became a generic per-page store (text + embeds)._
  - [x] **T2.5.5 Snip into a notebook**: in split screen the snip panel (T2.8.6) offers *Add to notebook*: a linked image embed (`bookId + page + bbox`), rendered when shown.
    - _Done 2026-12-03 · 6702db9 · Same embed machinery as T2.5.4 (`kind: 'snip'`, no label, tag `p. 74`), placed in the middle of the notebook's view._
  - [x] **T2.5.6 Writing on images** (§9.1): pen ink on a folder image in the image viewer, stored per image.
    - _Done 2026-12-03 · 75254f8 · Page-ink records keyed by the image's id (page 0), ink space = the image scaled to 595 units wide; screen-sized canvases. Bug found: the canvases were under the photo (React inserts the <img> later); z-index fixed it._
- [ ] **2.6 Transfer**
  - Spec: §8.
  - Bundle via the share sheet.
  - Web Bluetooth check from the extension page.
  - BLE GATT server plugin in Kotlin; chunked protocol with checksum and pairing code.
  - Mock-transport tests.
  - Split 2026-12-03. T2.6.1a–c are also v1's **T1.7.5** (the same bundle; the Chrome extension gets the same buttons).
  - [x] **T2.6.1a Bundle format + merge** 🧪 (core): `.bookdata` JSON (binary as base64, gzip in the app) with `formatVersion`; known tables, unknown tables kept as-is, stored files' bytes; merge = last write wins per record (tombstones too), books matched by sha256/fingerprint and stored files by hash with every reference rewritten, one-per-thing records matched by natural key.
    - Acceptance: round-trip tests; table-driven merge tests incl. two diverged copies converging; a newer version's unknown tables survive decode → encode.
    - _Done 2026-12-03 · cc60a74 · Return points and workspaces stay on their device (§7); the equation index is rebuilt. Books from the other device arrive without a file handle or thumbnail._
  - [x] **T2.6.1b Bundle in storage** 🧪: export reads every bundle table (tombstones included) and the folders' stored files' bytes; import merges in one transaction and stores the files; unknown tables from newer bundles are kept in a new `foreignRecords` store (Dexie v3 + migration test) and exported again.
    - _Done 2026-12-03 · 5678838 · Files' bytes go through the platform, so they're the app's part (T2.6.1c): storage lists which incoming files are new (`newStoredFiles`) and the app stores their bytes before `importTables`. `testEnv` takes an id prefix so two test devices don't make the same ids._
  - [x] **T2.6.1c Export / Import buttons**: on the start screen (both apps); gzip in a worker (CompressionStream); web: save/open a `.bookdata` file; Android: share sheet out, and open `.bookdata` files sent to the tablet (intent filter, Quick Share / Bluetooth file). A summary of what was merged.
    - _Done 2026-12-03 · 51ebd29 · No intent filter: a received `.bookdata` is picked with Import data… (an unknown extension has no reliable MIME type for a filter, and an octet-stream filter would offer the app for every file). Images' bytes travel in the bundle and are stored through the platform before the merge._
  - [ ] **T2.6.2 BLE sync** 👤 (needs new permissions on both apps and the devices: ask first): GATT server plugin (Kotlin) on the tablet, Web Bluetooth from the extension page after a click, 6-digit pairing code, record summaries, newer records in MTU-sized chunks with checksums, merge; mock-transport tests.
- [ ] **2.7 Release** — Play Store internal-testing build.
  - [x] **T2.7.1 In-app updates from GitHub Releases** (user request 2026-12-01; kit in `docs/github-updates/`). Start screen › App updates: check, notes, install with progress/cancel, test versions switch, all versions (older → saved to Downloads). Native Kotlin `updater` module (manifest, versions, verified resumable download; JUnit tests vs a fake GitHub) + `ReaderUpdater` Capacitor plugin + PackageInstaller session; `scripts/release-android.ts` (gate, cert check, `reader-release.json`, tag, `gh release`). Repo made public under PolyForm Noncommercial. Acceptance: v0.2.0 released and installed on the tablet; an in-app update to a test pre-release installs with data intact.
    - Done 2026-12-01 (commit cf02ce7). Surprise: a release APK can't be inspected over CDP (no WebView debugging); dev builds still can, signed with the same key.
  - [x] **T2.7.2 Update log** (user requests 2026-12-01). Builds on T2.7.1.
    - **Structured notes:** `CHANGELOG.md` sections have `### Significant` / `### Minor` lists (from 0.2.2; the release script refuses a section without them) and the manifest carries `changes: { significant, minor }` (an added key, `schema` stays 1). Older sections show as one "Changes" list. Parser: `core/updates/changelog.ts` (shared with the release script), Kotlin `Changes`.
    - **Top-right buttons on the start screen** (user request): **Appearance** (the in-book menu without the book-only controls) and **Updates**, which opens one window with an *Updates* tab (check, install, versions) and an *Update log* tab (the CHANGELOG bundled in the app, offline, up to the installed version, installed one marked). A dot on Updates marks an available update or a download.
    - **Before updating:** Install opens that version's log with **Install** / **Not now**; nothing downloads before Install.
    - **After updating:** the window opens once on "Updated to X" with every version since the one updated from (native stores the previous versionName).
    - Esc closes the window (or steps back from the log), even when focus left it.
    - Done 2026-12-01 (commit b62ed54). Device acceptance (update across 2 releases on the tablet) is the user's test of 0.2.2 → next.
- [x] **2.8 Calm feedback and motion** (user requests 2026-12-01)
  - [x] **T2.8.1 Status messages in the middle of the screen.** Messages like "the file was moved", "couldn't open", "loading" show centered over the screen, in the theme's text color (normal) or a red tone (errors; a new `--color-danger` token per theme), never as a line that pushes the start screen around. **No "Opening…" text:** opening a book just opens; a quiet indicator appears only if it takes longer than ~400 ms. Messages fade out on their own (errors stay until tapped). One component (`reader-ui/src/feedback/`) replaces the start screen's status line and the scattered toasts. Acceptance: open a book, a moved file and a failing URL in all 4 themes; nothing jumps or flashes.
    - Done 2026-12-01 (commit b59c7bd). Surprise: keeping the old book on screen while a new one opens meant its session closed before its view unmounted; it now closes in an effect after the swap (replace-book e2e).
  - [x] **T2.8.2 Transition animations, plan + build.** The plan (user asked for one first, record it in decisions.md and confirm before building):
    - *What animates:* the start screen ↔ book (a short cross-fade of the whole view), windows and menus (Updates, Appearance, equation popup/sheet: fade + a few px slide), status messages (fade), folder open/close (fade), page jumps (no animation: the page just appears, as now).
    - *How (cheap on the tablet):* only `opacity` and `transform`, on elements promoted only while animating (`will-change` set for the animation and removed after), CSS transitions/keyframes (compositor thread), never layout properties, never JavaScript per frame, never on page canvases. Durations 120–200 ms, one easing token. No animation while scrolling, zooming or inking.
    - *Budgets:* `pnpm bench` scenario for open-book and window-open: no long task over 50 ms, no extra dropped frames vs. Fast mode; checked on the Tab S6 Lite.
    - *Fast mode* (setting `ui.motion: 'full' | 'fast'`, in Appearance › Screen, default full): turns every transition and animation off (all duration tokens 0 ms) and skips the cross-fades, so everything appears at once. Reduce-motion (system or app) implies fast. Settings migration: an added key with a default (no schema change).
    - Done 2026-12-01 (commit 0a59852). Plan confirmed by the user. Entrance animations only (closing is instant); rise uses `translate` so inline-transformed windows keep their place. Bench `motion` green (book open budget ≤ 1 extra frame: Fast mode itself varies 1–2). **Tablet check pending.**
  - [x] **T2.8.3 Icons with hold-to-label** (user request 2026-12-01). Text buttons in compact places become icons: the equation window and tablet sheet's **Go to** (an arrow into a page) and **Pin** (a pushpin), plus the crop-adjust, expand/collapse and close buttons, and any other short text button in toolbars and menus (audit `reader-ui` for them). Icons come from `ToolbarIcon` (20 px line drawings in `currentColor`, so every theme colors them); add the new ones there.
    - **Holding a button shows its name above it** (touch and S Pen: ~450 ms press without moving; mouse: hover after ~600 ms; keyboard: on focus). A small label in the theme's colors, centered above the button and kept on screen at the edges. It disappears on release, and **a hold doesn't trigger the button**. A quick tap acts at once.
    - One shared `IconButton` (icon + `label` for the hint, `aria-label` and tooltip) replaces the ad-hoc `title` attributes, so screen readers keep the words. The hint fades (opacity), and appears instantly in Fast mode (T2.8.2).
    - Acceptance: e2e for tap vs hold (hold shows the label and doesn't act), keyboard focus shows it; all 4 themes; checked on the tablet with finger and S Pen.
    - Done 2026-12-01 (commit 0caee78). Hints go below the button when there is no room above (top toolbar). Surprise: the toolbar shifts when the equation count appears, so a still mouse ends up over another button (e2e waits for indexing). **Tablet check (finger + S Pen) pending.**
  - [x] **T2.8.4 Return arrow only; press feel** (user request 2026-12-01): the marker bar's ↩ Return shows only its arrow (its name stays for screen readers and the hold hint). Tapping or holding a control (marker chips "p. 5", buttons, tabs) never shows the system's blue highlight or selects its text; a pressed control darkens.
    - _Done 2026-12-01 · d449a52 · App-wide: no tap highlight color, no text selection or callout on buttons, tabs and radio/check labels; `:active` darkens by brightness (not animated). **Tablet check pending:** hold a marker chip._
  - [x] **T2.8.5 Copy text from the page** (user request 2026-12-01): a tool like the highlighter: drag over text and the words under it are copied (the PDF's text layer, in reading order), with a short "Copied" message. Scans copy their OCR layer as it is.
  - [x] **T2.8.6 Snip a part of the page** (user request 2026-12-01, "to export to an agent"): drag a rectangle on a page; the region is rendered sharp (higher than screen resolution) and can be copied as an image, shared (Android share sheet) or saved as PNG. The same snip later drops into notebooks (§9.3).
    - _Done 2026-12-02 · bc5692c · T2.8.5 + T2.8.6 together (one select gesture): Copy text and Snip tools in the ink toolbar (pen and mouse; fingers still scroll). Text in reading order, hyphenation rejoined. Snips at 4 px/pt, page colors, PNG; Copy / Share / Save. Android: native share sheet and image clipboard (the WebView has neither). **Tablet check pending:** copy a paragraph with the S Pen and paste it; snip a formula and share it to an AI app._

- [x] **2.x** Folders, notebooks and split screen in the Chrome extension (§9.5).
  - _Done 2026-12-04 · 0cf6353 · Nothing to build: the extension shares the start screen, folders, notebooks, split screen and the web platform's file storage. `e2e/extension/folders.spec.ts` checks a folder with a book and a notebook, typed text, Split, and a folder image stored and opened under the MV3 CSP._
