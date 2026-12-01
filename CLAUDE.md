# Agent Guide — Equation-Aware PDF Book Reader

You are building a PDF reader for studying textbooks: a **Chrome extension (v1)**, then an **Android tablet app (v2)**, sharing one TypeScript codebase. Read this file fully before doing any work.

## Documents (read in this order)
1. **`CLAUDE.md`** (this file): rules and workflow.
2. **`docs/status.md`**: **handoff**: where the project stands, the next task, the user's standing decisions and preferences, a code map, and gotchas from past sessions. **Read it before doing anything else in a new session.**
3. **`IMPLEMENTATION.md`**: the ordered task queue with acceptance criteria. **Your work comes from here.**
4. **`PLAN.md`**: the product/design spec. Read the sections a task references (`Spec: §x`) before starting it.
5. **`docs/decisions.md`**: decisions made during implementation. Create it if it doesn't exist.

If these documents conflict: the user's latest instruction > `docs/decisions.md` > `PLAN.md` > `IMPLEMENTATION.md` > this file. Point out the conflict instead of silently picking one.

## Product in one paragraph
The reader opens digital PDFs, and scans that already have an OCR text layer (we never OCR whole pages; only equation-label crops, see `docs/ocr-feasibility.md`).
- **Equations:** it detects equation labels like `(4.43)` and makes references like `(3.6)` clickable. They open a floating window with the cropped equation and a note.
- **Split view and markers:** 2–4 panes of the same book; per-book quicksave **markers** with a **↩ Return** button.
- **Ink:** pen and highlighter writing directly on pages.
- **Look and feel:** comfortable reading themes, a fast and responsive interface, and deep customization.
- **v2 (Android):** S Pen support, study **folders** (books + notebooks + annotations per subject), book + notebook split screen, and PC↔tablet transfer (file bundle, then Bluetooth LE).

## Commands
```
pnpm install          # install
pnpm dev              # web-harness dev server (fastest loop for reader-ui work)
pnpm dev:ext          # build the extension in watch mode → load apps/chrome-ext/dist unpacked
pnpm test             # Vitest, all packages
pnpm lint             # ESLint (includes import-boundary rules) + color-token check (scripts/check-color-tokens.ts)
pnpm typecheck        # tsc --noEmit across the workspace
pnpm e2e              # Playwright (web-harness + unpacked extension)
pnpm bench            # build web-harness, run bench/scenarios vs bench/budgets.json (non-zero exit on miss)
pnpm fixtures         # regenerate synthetic PDFs + expected JSON
pnpm dev:android      # Android web bundle in a browser dev server (port 5174)
pnpm build:android    # web build → cap sync → debug APK (needs JDK 21: set READER_JDK if JAVA_HOME is older)
                      #   APK: apps/android/android/app/build/outputs/apk/debug/app-debug.apk
node scripts/gradle.ts :updater:test           # Kotlin in-app updater tests (JVM, fake GitHub)
node scripts/release-android.ts <v> [--dry-run] # release to GitHub Releases (see README › Android app)
```
These scripts are created in T1.0.1. Keep them working, and if you add or rename one, update this list.

## Repository layout & boundaries
```
packages/core        pure TS, NO DOM, NO browser APIs: equations, layout math, navigation history,
                     ink codec/model, settings resolution, bundle format, Platform interface
packages/storage     Dexie schema + repositories; imports core only
packages/reader-ui   React app; imports core + storage; talks to the outside ONLY via Platform
packages/platform-web standard-web Platform impl shared by the browser apps; imports core only
apps/chrome-ext      MV3 extension; Platform impl for Chrome
apps/web-harness     plain web host for reader-ui (bench, e2e, tablet check)
apps/android         (v2) Capacitor; Platform impl for Android + native plugins
bench/               Playwright perf scenarios + budgets.json
fixtures/synthetic   generated, committed      fixtures/private   user's book pages, GITIGNORED
```
- **Never** use `chrome.*`, Capacitor or other platform APIs inside `packages/`. Add a method to `Platform` instead.
- Logic that can be pure **must** live in `core` and be unit-tested there. UI components stay thin.

## Non-negotiable rules

### Performance (PLAN.md §4, §5, §10.2)
- **Never block the main thread for more than 50 ms.** These always run in workers:
  - PDF parsing and rendering (PDF.js worker)
  - equation indexing
  - hashing
  - ink encoding of large batches
  - bundle (de)compression
- **No React state updates per frame.** Scrolling, zoom gestures and ink input are handled imperatively (refs, canvas, `transform`). React renders chrome, not frames.
- **Animate only `transform`/`opacity`**, ≤150 ms, and respect reduce-motion.
- **Virtualize everything that scales with book size:** pages, the equation list, the notes list, markers, and notebook pages.
- **Budget memory:** every canvas and bitmap goes through the render cache and its pixel budget. Don't allocate canvases outside it.
- **Benchmark tasks marked ⚡:** run `pnpm bench` before declaring them done. A budget miss is a failing test, not a note.
- **No network requests at runtime**, except fetching the PDF the user opened.

### Eye comfort & theming (§10.1)
- **No hard-coded colors** in `reader-ui`; use the CSS variables from `styles/tokens.css`. Lint enforces this.
- **Ink stores palette slots, not colors**; colors are resolved through the active theme.
- **Recolor pages only with the theme's color matrix** (`core/theme/page-recolor.ts`) applied as a GPU filter when a page bitmap is drawn. Never per-pixel CPU processing, and never PDF.js `pageColors`: in PDF.js 6 it is a whole-canvas filter that also turns off off-main-thread rendering.
- **Test every new UI surface in all four presets** (Paper, Sepia, Dusk, Night).

### Data safety (§7)
- Every record has `id` (UUID), `createdAt`, `updatedAt` and `deleted`. **Delete = tombstone** (`deleted: true`). Hard deletes only in an explicit "purge" path.
- **Schema changes = a new Dexie version with a migration and a migration test.** Never edit a released schema version.
- **Never write to, or modify, the user's PDF files.** Annotations live in IndexedDB.
- **Never lose input:** debounced saves must also flush on `visibilitychange`/`pagehide` and when a window or page is closed. An async IndexedDB write started in `pagehide` can be cut off by the unload: for small state, also write a synchronous journal (see `reader-ui/src/book/position-journal.ts`).
- The export bundle has a `formatVersion`. Import must accept older versions and **keep unknown record types** (from newer versions) as-is.

### Scope
- Digital PDFs, plus scans with an existing text layer. We never OCR whole pages: only equation-label crops, in a worker, for scans. Equation detection must tolerate OCR noise (garbled or missing labels).
- Don't add features, dependencies or settings not in `PLAN.md` without recording a decision. Ask the user if it changes what they get.
- Don't start v2 work before the user confirms the **v1 stable gate**.

## Workflow for each task
1. Pick the first unticked task in `IMPLEMENTATION.md` whose dependencies are done. Read its `Spec` sections in `PLAN.md`.
2. If the task is large, split it in `IMPLEMENTATION.md` first (`T1.2.3a`, `T1.2.3b`…).
3. Create a branch `t<id>-<slug>`, e.g. `t1.2.2-label-detector`.
4. **Write tests first** for pure logic in `core`. Implement, then wire into the UI.
5. Run `pnpm lint && pnpm typecheck && pnpm test`, plus `pnpm e2e` if UI changed and `pnpm bench` for ⚡ tasks.
6. Check every **Acceptance** item and the Definition of Done below.
7. Tick the task in `IMPLEMENTATION.md`, add a one-line note (date, commit hash, surprises), log decisions in `docs/decisions.md`, and update `docs/status.md` (where we are, next task, new gotchas).
8. Commit with the message `T<id>: <summary>`. Don't push or open PRs unless the user asked.

## Definition of Done
- [ ] All acceptance criteria of the task are met.
- [ ] Lint, typecheck and tests are green. E2E is green if UI was touched; bench is green for ⚡ tasks.
- [ ] New pure logic has unit tests, including edge cases and error paths.
- [ ] No new main-thread long tasks over 50 ms (check the dev-build long-task log).
- [ ] UI looks right in all 4 theme presets, at 90% and 150% UI scale, and with reduce-motion on.
- [ ] Keyboard-accessible: focus states visible, `Esc` closes overlays, new shortcuts registered in the shortcut registry (from T1.7.4; before that, in `reader-ui/shortcuts.ts`).
- [ ] No data-loss path: edits survive an immediate reload.
- [ ] `IMPLEMENTATION.md` is updated; `PLAN.md` and `docs/decisions.md` are updated if behavior differs from the spec.

## Code conventions
- **Language:** TypeScript strict, ES modules, no `any`. Use `unknown` + narrowing at boundaries.
- **Naming:** files in `kebab-case.ts`, React components in `PascalCase.tsx`, one component per file.
- **Units:**
  - geometry is in **PDF page space (points)** unless the name says otherwise (`cssPx`, `devicePx`)
  - page numbers are **0-based internally** and 1-based only in UI text
- **Errors:** never swallow them. Show a calm, non-blocking toast for user-facing failures; log details in dev builds.
- **Dependencies:** prefer the platform. Before adding one, check its size and maintenance status and note why in `docs/decisions.md`. Known dependencies: `pdfjs-dist`, `dexie`, `react`, `perfect-freehand`, `hash-wasm`, `pdf-lib` (fixtures/export), `fast-check` (tests), `fake-indexeddb` (tests), `tesseract.js` + `@tesseract.js-data/eng` (label OCR on scans, lazy-loaded, ~6 MB of bundled assets).
- **Comments:** explain *why*, not *what*. Every performance-motivated trick gets a one-line comment naming the budget it protects.

## Known gotchas
- **MV3 CSP:** extension pages need `'wasm-unsafe-eval'` for PDF.js decoders and hash-wasm. Remote scripts are forbidden, so bundle everything.
- **PDF.js renders off the main thread only without `pageColors`** (its renderer worker, `GlobalWorkerOptions.rendererSrc`). Passing `pageColors` or a `canvasContext` silently falls back to painting on the main thread.
- **PDF.js worker URL:** in the extension, set `GlobalWorkerOptions.workerSrc` via `chrome.runtime.getURL(...)`.
- **Chrome's built-in PDF viewer can't be scripted.** We redirect to our own `viewer.html` via `declarativeNetRequest`.
- **Local files:** `file://` access needs the user to enable "Allow access to file URLs" *and* `host_permissions: ["file:///*"]` in the manifest. Detect the toggle with `chrome.extension.isAllowedFileSchemeAccess()` and guide them. Chrome's `fetch()` rejects `file:` URLs even then: use `XMLHttpRequest`.
- **Playwright e2e:** unpacked extensions it loads have file access on, and `route.fulfill` responses skip CORS checks; simulate a CORS block with `route.abort()`.
- **PDF.js text items** are often split mid-token, and math glyphs extract as junk. Rely on positions and labels, never on the equation text.
- **Scanned PDFs** are often JBIG2 (or JPX) images, which PDF.js decodes with WASM modules from `pdfjs-dist/wasm/`. Set `wasmUrl` and bundle those files, or scanned pages render blank.
- **`desynchronized` canvases** may have no effect on some GPUs; don't depend on them for correctness.
- **Web Bluetooth** must be called from a visible page after a user click (not the service worker), and only works as a BLE *central*.
- **IndexedDB in the extension** is per extension ID. Use a fixed `key` in the manifest during development so the ID (and data) stays stable across reloads.

## When to stop and ask the user
- A budget in `bench/budgets.json` can't be met without changing the spec.
- You need private fixtures (`fixtures/private/`) or device testing on the Tab S6 Lite.
- A task needs a new permission in the manifest, a new runtime dependency over ~50 KB gzipped, or any network access.
- Anything would change stored data in a non-backward-compatible way.
- Store submissions (Web Store, Play Store): always 👤.

## Copyright
Textbook PDFs belong to their publishers. **Never commit them**, never upload them anywhere, and don't paste their content into issues or logs. Only synthetic fixtures are committed.
