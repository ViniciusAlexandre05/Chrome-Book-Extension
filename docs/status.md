# Project status & handoff

**Read this right after `CLAUDE.md`.** It holds what a new agent session needs to continue the work: where the project stands, what the user has decided, how they like to work, and what past sessions learned the hard way. Keep it current: update it at the end of every task, in the same commit as the completion note.

_Last updated: 2026-11-26, after T1.5.2._

## Where we are
- **v1 (Chrome extension):** phases 1.0–1.4 are done: setup, viewer, equation engine, equation windows and notes, split view and markers. In **Phase 1.5 (ink)**, T1.5.1 (codec) and T1.5.2 (stroke model) are done.
- **Next task: T1.5.3, the ink input layer.** Then T1.5.4 (ink rendering ⚡) and Phase 1.7. The ticked boxes in `IMPLEMENTATION.md` are the source of truth.
- **Needs the user (👤):**
  - Phase 1.6, the tablet browser check.
  - Store submission.
  - The **v1 stable gate**: don't start v2 (Android) until the user confirms it.
- **v2 (Android): not started.** Label-crop OCR was checked and is viable on the Tab S6 Lite (`docs/ocr-feasibility.md`).
- **Last full check (T1.5.2):** 629 unit tests and lint/typecheck green. At T1.4.4: 61 e2e tests and all 10 bench scenarios passed.

## How the user wants to work
- **Keep implementing `IMPLEMENTATION.md` tasks in order until the user says stop.** "continue" means: go on to the next task.
- **After each task:**
  1. Commit on the task branch (`T<id>: <summary>`).
  2. Make a second commit, `T<id>: record completion note`, that fills in the commit hash.
  3. Fast-forward `main`, then **push `main`** to `origin` (GitHub, ViniciusAlexandre05/Chrome-Book-Extension).
- **The GitHub repo must stay PRIVATE.** Never change its visibility.
- **Reports:** after a task (or a group), summarize in plain language what the user now gets, the bugs found and fixed, and the limits. The user is a student reading their own textbook. Their main book is a scan with an OCR text layer (see memory `scanned-book-scope`).
- **Decisions the user already made** (don't ask again):
  - `host_permissions: ["file:///*"]` is approved, so local PDFs open.
  - **No auto-redirect** of PDFs (no declarativeNetRequest). The user opens a PDF and **clicks the extension's button** to open it in the reader.
  - Label OCR with `tesseract.js` + `@tesseract.js-data/eng` is approved (lazy-loaded, only on scans, only equation-label crops).
  - Scope covers digital PDFs **and** scans that already have a text layer. We never OCR whole pages.

## Code map (what lives where)
- **`packages/core/src`** (pure TS, unit-tested):
  - `equations/`: label detection, references, resolve, overrides, notes.
  - `ink/`: `codec` (binary format), `simplify` (RDP), `grid`, `page-ink` (`PageInkModel`, eraser, undo).
  - `markers/`
  - `navigation/history.ts`: jump history and ↩ Return.
  - `panes/`: split layouts, `workspace.ts` restore.
  - `windows/window-stack.ts`: pinned equation windows.
  - `layout/`: page layout, zoom, trim, destinations.
  - `render/`: budget cache.
  - `settings/`: defaults and resolution.
  - `theme/`: presets, palette slots, page recolor matrix.
  - `model/records.ts`: every stored record type.
- **`packages/storage/src/repositories.ts`:** Dexie repos. Use `putKnown` / `deleteKnown` for writes that must survive an immediate reload (see Gotchas).
- **`packages/reader-ui/src`:**
  - `book/BookView.tsx` is the central wiring of a book: panes, histories, markers, overrides, workspace.
  - `book/use-workspace.ts` saves the workspace.
  - `viewer/page-scroller.ts` is the imperative, virtualized page view. `viewer/pane-set.ts` manages 1–4 panes.
  - `render/` holds the render scheduler.
  - `shortcuts.ts` registers keyboard shortcuts.
  - `styles/tokens.css` holds the color tokens; `shell.css` holds the styles.
- **`apps/chrome-ext/src`:** `background.ts` (toolbar-button click → open in reader), `open-in-reader.ts`, `platform.ts`, `viewer.tsx`.
- **Tests:**
  - e2e: `e2e/web-harness/*.spec.ts` and `e2e/extension/`.
  - Bench: `bench/scenarios/*.ts` (registered in `bench/scenarios/index.ts`), with budgets in `bench/budgets.json`.
- **Why things are the way they are:** `docs/decisions.md`, one section per task. Read the relevant sections before changing an area.

## Gotchas learned in past sessions
- **Shell (Windows + Git Bash):**
  - Long heredocs containing JS/TS often fail ("unexpected EOF"). Write files with the Write tool instead, or write a `.cjs` script to the scratchpad and run it with node.
  - `/tmp` is not reliable; use `$TEMP` or the scratchpad.
- **Running one test file:** use `npx vitest run --project core src/ink` (the filter is relative to the project root). A repo-relative path finds no tests.
- **Strict TS types:**
  - `packages/core` has **no DOM lib types**. For `performance` in core tests, cast through `globalThis`.
  - e2e has no DOM types either: cast via `globalThis`.
- **IndexedDB and unload:** a read-then-write transaction started just before a reload is aborted between its two steps, which loses the edit. For user edits, write records you already hold with `putKnown` / `deleteKnown`, which take one request. Small state also goes into a synchronous localStorage journal (`json-journal.ts`, `position-journal.ts`).
- **Workspace restore:** saving starts only after the restore is applied (`applied()`). Otherwise an early save, such as React StrictMode's remount, overwrites the saved workspace.
- **Theme filter:** the GPU SVG filter has a constant `url()`, so anything that caches a drawn bitmap (crops, windows) must key on the theme matrix (`filterKey`). Otherwise it keeps the old theme.
- **Bench (headless, software GPU):** the first frame after a layout switch takes about 55 ms, which Playwright reports as a long task with no script running. `scroll-split-2` therefore budgets long tasks only during the scroll phase. If a bench run hangs, kill the stale process and rerun with a timeout.
- **e2e:** on tall pages, mouse coordinates can fall outside the viewport, so drag near the top of the page (`r.y + 200`).
- **Lint:** react-hooks exhaustive-deps applies to the memoized `scrollerRef` getters in `BookView`. Core forbids non-null assertions; use `?? fallback`.

## Updating this file
At the end of each task, update **Where we are** and anything newly learned in **Gotchas** or **How the user wants to work**. Keep it short: details belong in `docs/decisions.md`.
