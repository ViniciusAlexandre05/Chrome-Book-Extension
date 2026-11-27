# Project status & handoff

**Read this right after `CLAUDE.md`.** It holds what a new agent session needs to continue the work: where the project stands, what the user has decided, how they like to work, and what past sessions learned the hard way. Keep it current: update it at the end of every task, in the same commit as the completion note.

_Last updated: 2026-11-27, after T2.2.6 (marker management) and T2.2.5 (page text quality)._

## Where we are
- **Current focus: the Android app (v2).** On 2026-11-26 the user asked to focus on Android and make it "usable and efficient", before the v1 gate. See `docs/decisions.md` "v2 started before the v1 gate".
- **Done for Android:**
  - T2.1.1: the shell.
  - T2.1.2: books are **read in place, never copied** (the user insists: books exceed 100 MB). Verified on the tablet.
- **Building:** JDK 21 is installed (`C:/Program Files/Eclipse Adoptium/jdk-21.0.13.10002-hotspot`). Run `READER_JDK="<that path>" pnpm build:android`.
- **The tablet is connected over USB** (adb at `$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe`, device SM-P625). The user allows installing and testing on it.
  - Inspect the app's WebView: `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`, then Playwright `connectOverCDP`.
  - Wake the screen with `adb shell input keyevent KEYCODE_WAKEUP`.
  - Test only with synthetic fixtures pushed to `/sdcard/Download/reader-test-*.pdf` (media-scan them). Never open the user's own books.
- **User-requested, in order (2026-11-27):** T2.2.6 marker management ✓, T2.2.5 page text quality ✓, T2.2.7 printed page numbers ✓, T2.2.8 numbered chapters ✓; now the roadmap below. Folder add flow: keep in place / copy / move (see decisions.md).
- **Next for Android, in order:**
  1. **T2.2.3 (in progress): pinch + fling smoothness.** Done before it: T2.2.1 (equation sheet), T2.2.2 (touch toolbar), and the toolbar and marker-bar review.
     - **Pinch works** (CDP two-finger test → 206%, sharp). But each move relayouts and re-renders, so pinch frames reach p95 50 ms and max 167 ms. **Next:** during the gesture, CSS-`transform: scale` the pages container; relayout and render once on release.
     - **Fling:** p95 50 ms, 145 of 717 frames over 33 ms, no JS long tasks.
       - The CPU profile shows the main thread idle about 60% of the time; `drawImage` takes ~155 ms per 3 s.
       - The trace shows GPU thread and `DrawFn_DrawGL` busy: the cost is uploading full-page textures (~7 MB each at DPR 1.5).
       - Tried: a per-frame draw budget (6 ms, paint in rAF, centre-first). No p95 gain, so it was reverted.
       - **Ideas to try next:** smaller canvases during fast scroll (draw the low-res bitmap at its own size, CSS-scaled up); `bitmaprenderer` (`transferFromImageBitmap`, zero-copy) when the theme filter is none; render width capped below DPR while flinging.
     - Device scripts are in `scripts/device/`: `cdp.cjs` (eval in the WebView), `fling.cjs` (frame stats), `pinch.cjs`, `trace-fling.cjs`, `profile-fling.cjs`. Run them with node from the repo root after the adb forward to :9333.
  2. Ink: T1.5.3 (input), T1.5.4 (rendering ⚡), then 2.3 (S Pen).
  3. Then 2.4 onward.
- **v1 still open:** T1.5.3–T1.5.4 (shared with Android) and Phase 1.7. Phases 1.0–1.4, T1.5.1 and T1.5.2 are done.
- **Needs the user (👤):** OCR on their real scanned book (on-device), store submissions.
- **Last full check (2026-11-27):** 687 unit tests, 72 e2e, all bench scenarios, lint and typecheck green. (One full e2e run took 1.1 h with 2 index-wait timeouts under machine load; reruns were green in 1.8 min.)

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
- **`apps/android`:**
  - `src/android-platform.ts`: the Platform.
  - `android/.../DocRangeHandler.java`: range reads of the user's file.
  - `src/native.ts`: the plugin binding.
  - `android/`: the Gradle project; its `ReaderNativePlugin.java` must stay in sync with `native.ts`.
  - `android/app/src/main/assets/public` is generated by `cap sync` and gitignored.
- **`apps/chrome-ext/src`:** `background.ts` (toolbar-button click → open in reader), `open-in-reader.ts`, `platform.ts`, `viewer.tsx`.
- **Tests:**
  - e2e: `e2e/web-harness/*.spec.ts` and `e2e/extension/`.
  - Bench: `bench/scenarios/*.ts` (registered in `bench/scenarios/index.ts`), with budgets in `bench/budgets.json`.
- **Why things are the way they are:** `docs/decisions.md`, one section per task. Read the relevant sections before changing an area.

## Gotchas learned in past sessions
- **Never use `sed` with a backslash-backtick pattern on Windows Git Bash:** in GNU sed that sequence means "start of buffer" (it prefixed every line of decisions.md with a backtick). For text with backticks, write a .cjs script with the Write tool.
- **The user may be using the tablet:** if the app state changes unexpectedly (layout, menus, theme), stop driving it and ask.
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
- **Page sharpness:** a page canvas must land 1:1 on device pixels (exact render width, `pixelExactCss`, slots snapped to the live grid phase including scroll). Chrome keeps `scrollTop` in whole CSS px, so at DPR 1.5 odd offsets are half-pixels. Don't reintroduce width quantization or CSS-stretched full renders; `sharpness.spec.ts` guards it.
- **Lint:** react-hooks exhaustive-deps applies to the memoized `scrollerRef` getters in `BookView`. Core forbids non-null assertions; use `?? fallback`.

## Updating this file
At the end of each task, update **Where we are** and anything newly learned in **Gotchas** or **How the user wants to work**. Keep it short: details belong in `docs/decisions.md`.
