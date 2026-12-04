# Project status & handoff

**Read this right after `CLAUDE.md`.** It holds what a new agent session needs to continue the work: where the project stands, what the user has decided, how they like to work, and what past sessions learned the hard way. Keep it current: update it at the end of every task, in the same commit as the completion note.

_Last updated: 2026-12-04. **Released v0.3.0 (code 7) on 2026-12-04** with everything since v0.2.3 (notebooks, split, drag-in, folder files, export/import, spreads, paging, settings screen, taps, focus mode); the tablet updates from Updates › Install, then runs the "On the tablet" checks below. **Phase 2.5:** T2.5.1 notebooks ✓, T2.5.2 typed text ✓ (Type text tool in a notebook: tap, type, move, delete), T2.5.3 split screen ✓ (folder **Split** button: book + notebook side by side, divider, pickers, remembered), T2.5.4 equation drag-in ✓ (drag or tap the window/sheet's "Add to the notebook" handle; tap an embed to jump); T2.5.5 snip into a notebook ✓ (snip panel › Add to notebook in a split); T2.5.6 writing on images ✓ (pen on a folder image; the mouse pans until drawing is on). **Phase 2.5 is done.** Phase 2.6 (transfer) split into T2.6.1a–c (bundle file, = v1's T1.7.5) and T2.6.2 (BLE, needs the user's OK for new permissions): T2.6.1a core format + merge ✓, T2.6.1b storage export/import + Dexie v3 `foreignRecords` ✓, T2.6.1c Export/Import data buttons ✓ (start screen, both apps; also v1's T1.7.5). Next: **T2.6.2 BLE sync needs the user's OK** (new Bluetooth permissions on both apps, device testing): ask before starting it. Otherwise the open items below (T2.2.3b fling, Phase 1.7). T1.7.4 shortcut registry ✓ (`?` overlay, remap/off/reset, conflicts), T1.7.3 comfort ✓ (Appearance › Comfort: size, compact, reduce motion, focus mode, 20-20-20 reminder). T1.7.2 split: a ✓ spread layout math, b ✓ two-page spreads (Appearance › Pages); c ✓ one page at a time / turn pages sideways (Appearance › Moving through pages). T1.7.1 settings screen ✓ (Appearance › All settings…). **Phase 1.7 is done except T1.7.6 (release, 👤).** 2.x (folders etc. in the extension) ✓: checked with an extension e2e. **What remains needs the user:** T2.6.2 BLE (permissions OK), T2.2.3b and T2.3.3 (tablet), T1.6.1 (tablet browser), T1.7.6 and 2.7 (store releases). (The Android release is done: v0.3.0.) **On the tablet also:** focus mode (a tap brings the bars back). **On the tablet also:** Export data → Share to the PC; Import data… a file exported from the PC. **On the tablet also:** write on a photo with the S Pen, then pinch and pan it. **On the tablet also:** drag an equation from the sheet into the notebook with a finger and with the S Pen. **On the tablet also:** Split in a folder, both orientations; drag the divider; write in the notebook pane. **On the tablet next time also:** type in a notebook with the on-screen keyboard (finger tap and S Pen tap with Type text), move a box by its handle. Before that, 2026-12-01: Phase 2.8 done and released as **v0.2.3** for the user to test on the tablet (transitions + Fast mode, hold an icon for its name). Since then, not released: T2.4.3c (images and other files in folders) and T2.4.4 (Share → Add to folder…, folder tabs), T2.4.5 (Annotations tab). **On the tablet next time:** share a photo and a PDF from Files or Gallery into a folder; add a photo and a .py file and open both. User requests of 2026-12-01 done: T2.8.4 (Return arrow only, darker press), T2.8.5–T2.8.6 (copy text, snip with copy/share/save). **On the tablet next time also:** hold a marker chip (no blue); copy text with the S Pen and paste it; snip a formula and share it to an AI app. Next: phase 2.5 (notebooks + split screen). **On the tablet next time also:** make a notebook in a folder and write in it with the S Pen._

## Where we are
- **In-app updates (T2.7.1, user request 2026-12-01) ✓.** The tablet runs **v0.2.1-test1**, updated from inside the app (verified end to end, data intact). Google Play Protect flags each in-app update as a harmful app; the user taps *More details › Install anyway* (see decisions.md T2.7.1). The fix for the UI staying "installing" after a Play Protect block is in main and ships with the next release (bump to 0.2.1 / code 4 or later). **Releasing:** bump versionName/versionCode in `app/build.gradle`, add a CHANGELOG section, commit, `READER_JDK=... node scripts/release-android.ts <v>` (`--dry-run` first). The signing key is `C:/Users/vinic/Documents/Reader-signing-key/reader-signing.keystore` via `apps/android/android/local.properties` (never commit or publish it). Kotlin updater tests: `node scripts/gradle.ts :updater:test`.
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
- **User-requested 2026-12-01:** T2.2.9 equation hotspots in the right place (page box offset and rotation; INDEX_VERSION 3) ✓, T2.2.10 link hint option ✓. **On the tablet next time:** ask the user whether hotspots in their own books now line up.
- **Next for Android, in order:**
  0. T2.2.4 ✓ (keep screen on with an idle limit, rotation lock). **On the tablet next time:** check Appearance → Screen → Rotation locks the app, and that the screen stays on.
  1. **T2.2.3b (needs the tablet): portrait fling ≤ 22 ms p95** (now 33–50; landscape 16.8 ✓, pinch ✓ in T2.2.3a). See IMPLEMENTATION.md for the profile and ideas. Device scripts in `scripts/device/` (`fling.cjs`, `profile-fling.cjs` swipe along the current orientation; `trace-fling.cjs`, `pinch.cjs`). Rebuild + reinstall + reopen the test book: build:android, adb install -r, launch, forward :9333, click the "reader-test-long-book" library entry.
  2. Ink: T1.5.3 ✓, T1.5.4 ✓ (rendering, ⚡ ink-latency p95 16.7 ms), T1.5.5 ✓ (ink saved per page + journal; ⚡ scroll-1000-inked 16.8 ms), T1.5.6 ✓ (ink toolbar), T2.3.1 ✓ (pens write in the WebView: the touchType bug; hover cursor), T2.3.2 ✓ (handwritten equation notes), T2.3.3 👤 (latency vs Samsung Notes: needs the user writing). 2.4 study folders: T2.4.1 ✓ (schema v2, repositories), T2.4.2 ✓ (folder home), T2.4.3a ✓ (add several PDFs), T2.4.3b ✓ (copy / move, verified before deleting; tested with throwaway synthetic files), T2.4.3c ✓ (images and other files; on the tablet: add a photo and a .py file, open both), T2.4.4 ✓ (share to folder, tabs; on the tablet: share from Gallery / Files), T2.4.5 ✓ (Annotations tab), **then 2.5**: T2.5.1 ✓ (notebooks), T2.5.2 ✓ (typed text), T2.5.3 ✓ (split screen), T2.5.4 ✓ (equation drag-in), T2.5.5 ✓ (snip into a notebook), T2.5.6 ✓ (writing on images): phase 2.5 done (see IMPLEMENTATION.md). Gotcha: when a range read fails while registering a book, PDF.js loading hung instead of rejecting (seen once on the device, before the file: fix); worth a timeout if it shows up again, then T2.4.4–T2.4.5 (see IMPLEMENTATION.md). **Ask the user to try with the S Pen:** side-button erase and the hover cursor (adb can't inject those). When the tablet is away (user said 2026-11-30: "continue implementing without the tablet"), go on with these and leave device measurements for later.
  - Two/three-finger tap gestures: T2.2.11 ✓ (2026-12-04; on the tablet: try them with real fingers).
  3. Then 2.4 onward.
- **v1 still open:** T1.7.6 release (👤: Web Store upload) and T1.6.1 (tablet browser check). The v1 stable gate needs the user. Phases 1.0–1.4, T1.5.1 and T1.5.2 are done.
- **Needs the user (👤):** OCR on their real scanned book (on-device), store submissions.
- **Last full check (2026-12-03):** 966 unit tests, 140 e2e, lint and typecheck green; bench scroll-folder-split and scroll-split-2 green (full bench last run 2026-11-30).

## How the user wants to work
- **Keep implementing `IMPLEMENTATION.md` tasks in order until the user says stop.** "continue" means: go on to the next task.
- **When the user stops or interrupts mid-task** (user request 2026-12-01), leave a handoff so the next agent resumes exactly there:
  1. Commit the unfinished work on its task branch as `T<id> (WIP, interrupted): …`, hooks on. Don't merge it into `main`.
  2. Write an "Interrupted work" section at the top of this file on `main`: the branch and commit, what's done, what fails and the suspects, and the remaining steps.
  3. Commit and push `main`.
- **After each task:**
  1. Commit on the task branch (`T<id>: <summary>`).
  2. Make a second commit, `T<id>: record completion note`, that fills in the commit hash.
  3. Fast-forward `main`, then **push `main`** to `origin` (GitHub, ViniciusAlexandre05/Chrome-Book-Extension).
- **The GitHub repo is PUBLIC** since 2026-12-01 (user decision, for the in-app updater), under PolyForm Noncommercial (`LICENSE.md`). Commits use the GitHub noreply email (`198402462+ViniciusAlexandre05@users.noreply.github.com`, set in the local git config); never commit with the university email. Never commit textbook content, keys or private fixtures.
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
  - `notebooks/notebook.ts`: notebook paper, titles, zoom, page order. `notebooks/text-boxes.ts`: typed text boxes.
  - `navigation/history.ts`: jump history and ↩ Return.
  - `panes/`: split layouts, `workspace.ts` restore.
  - `windows/window-stack.ts`: pinned equation windows.
  - `layout/`: page layout, zoom, trim, destinations.
  - `render/`: budget cache.
  - `settings/`: defaults and resolution.
  - `theme/`: presets, palette slots, page recolor matrix.
  - `model/records.ts`: every stored record type.
  - `bundle/`: the `.bookdata` transfer format and merge (T2.6.1a).
- **`packages/storage/src/repositories.ts`:** Dexie repos. Use `putKnown` / `deleteKnown` for writes that must survive an immediate reload (see Gotchas).
- **`packages/reader-ui/src`:**
  - `book/BookView.tsx` is the central wiring of a book: panes, histories, markers, overrides, workspace.
  - `book/use-workspace.ts` saves the workspace.
  - `split/FolderSplitView.tsx`: a folder's book + notebook split (the shell's `state.split`). `split/split-bridge.ts`: the panes' link (book renders/jumps, notebook drops); `DragToNotebook` is the equation handle.
  - `notebook/`: `NotebookView` (full screen), `notebook-scroller.ts` (imperative notebook pages, reusing `InkInput`), `page-text-layer.ts`, `page-embed-layer.ts`, `notebook-page-store.ts` (typed text and embeds, journaled per page), `NotebooksTab`.
  - `viewer/page-scroller.ts` is the imperative, virtualized page view. `viewer/pane-set.ts` manages 1–4 panes.
  - `render/` holds the render scheduler.
  - `shortcuts.ts`: the live, remapped shortcut list (registry in `core/input/shortcuts.ts`); `settings/ShortcutsHelp.tsx` is the `?` overlay.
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
- **Release builds (what the tablet runs now) have no WebView debugging.** For CDP device scripts, install a dev build first: `pnpm build:android` then `adb install -r` (same key and versionCode, so it replaces the release; never lower versionCode).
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
- **Status messages (T2.8.1):** use `useFeedback()` (`show(text, { tone, action, sticky, key })`, `busy()`) instead of local error state or inline status lines; nothing should be added to the start screen's flow for a message.
- **Animations (T2.8.2):** entrance keyframes on opacity/`translate` with the `--duration-enter`/`--duration-view` tokens (0 in Fast mode and reduce-motion). Use `translate`, not `transform`, in keyframes for anything positioned with an inline transform. Infinite animations need an explicit `animation: none` under `[data-motion='fast']` and reduce-motion.
- **Icon buttons (T2.8.3):** new compact buttons use `IconButton` (`label` = accessible name, `hint` = longer text), never a `title` attribute.
- **Lint:** react-hooks exhaustive-deps applies to the memoized `scrollerRef` getters in `BookView`. Core forbids non-null assertions; use `?? fallback`.

- **e2e flake (seen once, 2026-12-04):** `markers.spec` "quick succession" failed in one full run and passed alone (3×) and in the next full run. Rerun it alone before chasing it.
- **`theme-switch` bench flake (seen 2026-12-01):** in a full `pnpm bench` run it can record one long task of exactly 50 ms (on main too); alone it passes every time. Rerun it alone before chasing it.
- **React StrictMode (dev) mounts twice:** effect cleanups run once before the real mount. A store made in `useMemo` and "closed" in a cleanup must stay usable after close (make close a flush), or the dev app silently ignores edits.
- **e2e "Maximum update depth":** a hook fed a fresh array or object every render (e.g. `[...map.values()]`) into an effect that sets state loops forever. Memoize the input. `share-to-folder.spec` checks the folder screen for it.

## Updating this file
At the end of each task, update **Where we are** and anything newly learned in **Gotchas** or **How the user wants to work**. Keep it short: details belong in `docs/decisions.md`.
