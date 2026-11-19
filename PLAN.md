# Equation-Aware PDF Book Reader — Implementation Plan

Targets: **Chrome extension first (v1)**, then an **Android app (v2)** for the Samsung Galaxy Tab S6 Lite. Both share one codebase.
Scope: **digital PDFs, and scanned PDFs that already carry an OCR text layer**. We never OCR whole pages; scans only get a tiny OCR pass over equation-label crops (§3.2 step 6). A scan without a text layer opens and renders, but gets no equation links. On scans, equation detection must tolerate OCR noise (§3.2 step 6).

## 1. What we're building

| Feature | Description | Version |
|---|---|---|
| **Equation references** | Text like "Using (3.6) for ..." becomes a link. Hovering or tapping it opens a window showing equation (3.6), cropped from the page where it's defined. | v1 |
| **Equation windows** | Windows can be pinned, dragged and resized, and several can be open at once. A search box (`3.6`) jumps to an equation or opens its window. | v1 |
| **Equation notes** | Plain text notes per equation. On Android, you can also handwrite them with the S Pen. | text v1, S Pen v2 |
| **Page ink** | Write and highlight directly on PDF pages. On PC this works with a mouse or a Windows pen; on Android with the S Pen. Designed to stay fast in long books (§5). | v1 (PC), v2 (S Pen) |
| **Split view** | The same book in 2–4 panes, each scrolling and zooming on its own. | v1 |
| **Quicksave markers** | Per-book markers. Drop a marker, jump to it, and use **↩ Return** to go back to where you were before the jump. | v1 |
| **Study folders** | Subject folders (e.g. "Robotics") that hold the books and PDFs for a subject plus your own notebooks. Each folder also gathers every annotation in it. The screen can be split between a book and a notebook. | v2 |
| **Transfer** | Move notes, ink, markers, folders and notebooks between PC and tablet: first as an export file, then via Bluetooth sync. | file v1, BLE v2 |

The screenshot (Craig, *Introduction to Robotics*) shows the typical case: the label `(4.43)` is right-aligned on the equation's line, and references like `(3.6)` appear inline in the text.

## 2. Architecture

**One TypeScript web app on PDF.js, packaged twice.**
- **v1:** a Manifest V3 Chrome extension whose viewer page is our app.
- **v2:** the same app wrapped in **Capacitor** (an Android WebView plus native plugins for files, Bluetooth and stylus input).

All code that isn't specific to the extension goes into shared packages from day one. That way v2 is mostly packaging and touch UX, not a rewrite.

**Built in v1 so folders are easy in v2:**
- **Generic panes:** a split-view pane hosts a *document view*, not specifically a PDF. In v1 the only kind is `pdf`; v2 adds `notebook`, `image` and `annotations`.
- **General ink engine:** it draws on any page with a size (§5), so a PDF page and a notebook page use the same code.
- **Folders in the data model:** books get a `folderIds` field from the start, so v1 data drops into folders without a migration.

```
repo/
├─ packages/
│  ├─ core/          # pure TS, no DOM: equation indexer, ref parser, data models, ink codec, bundle format
│  ├─ reader-ui/     # React app: virtualized viewer, panes, equation windows, ink layer, marker bar
│  └─ storage/       # Dexie (IndexedDB) repositories + export/import bundle
├─ apps/
│  ├─ chrome-ext/    # v1: MV3 manifest, PDF interception, viewer.html, library page
│  └─ android/       # v2: Capacitor project, intent filters, BLE GATT server plugin (Kotlin)
├─ bench/            # performance harness (long-book scroll, ink stress tests)
└─ fixtures/         # sample PDF pages + expected equation index
```

Stack: pnpm workspaces, Vite, TypeScript, React, `pdfjs-dist`, Dexie, `perfect-freehand` (pressure-based stroke shapes), Vitest, Playwright, the CRXJS Vite plugin, and later Capacitor.

## 3. Equation engine

Runs in a Web Worker and is cached in IndexedDB, keyed by `bookId`.

### 3.1 Book identity
A book is recognized by `SHA-256(file bytes)`, with PDF.js `fingerprints[0]` as a fast path; both are stored on the `Book` record, whose own `id` is a UUID like every record (see `docs/decisions.md`, T1.1.1). Notes, ink and markers follow the book across renames and devices.

### 3.2 Find equation definitions (labels)
1. Read each page's text with positions (`page.getTextContent()`), then **merge items into lines** by baseline. Labels are often split into pieces like `(`, `4.43`, `)`.
2. **Label candidate:** a run that matches `^\(\s*(\d+|[A-Z])(\.\d+)+[a-z]?\s*\)$`, sits in the outer 25% of the text block's width, and is separated from other text on its line by a large gap.
3. **Learn the book's style automatically:** after about 20 pages, find which side labels sit on and what pattern they follow, and use that to drop false positives.
4. **Equation area:** expand up and down from the label line until hitting a prose line (one that starts at the left margin and spans more than ~70% of the width) or a large gap. This handles multi-line equations like (4.45) and (4.47).
5. Store `{label, page, bbox, confidence}`.
6. **OCR tolerance (scans):** an OCR layer garbles some labels (`(2.43)` → `243`, `(2.44)` → `44` + `2.` out of order) and drops others. In the learned label column, accept digit runs that fit the learned pattern once the parentheses and dot are restored *and* fit the label sequence between their clean neighbours; give them lower confidence. Labels missing from (or garbled in) the text layer are found as isolated ink in the label column of the page image and read by a small bundled OCR run on the label crop only, never whole pages; if OCR can't read one, it is named from the numbering sequence with lower confidence (`docs/ocr-feasibility.md`).

### 3.3 Find equation references
Match these forms:
- `(3.6)`, `(3.6)–(3.8)`, `(3.6) and (3.7)`
- `Eq. 3.6`, `Eqs. (3.6)`, `Equation (3.6)`

Skip matches preceded by `Fig.`, `Figure`, `Section`, `Table`, `Chapter`, `Example`, `Exercise` or `page`. A reference only becomes a link when its label is in the index.

### 3.4 Edge cases
- **Duplicate labels:** prefer the definition in the same chapter, otherwise the closest one before the reference.
- **Wrong crop:** the user can drag-adjust the crop, and the fix is saved as an override.
- **Missing equation:** "Add manually" lets the user draw a box and type the label.
- **Why images instead of text:** equations are shown as **rendered crops**, because their glyphs often extract as junk text. The labels themselves are plain digits, so detection still works.

### 3.5 Indexing performance
- **Progressive:** the indexer starts at the current page and works outward, so the chapter you're reading gets links within about a second. The rest of the book is indexed in the background at low priority.
- **One-time:** the index is saved per book. Reopening a book costs nothing; the index is only rebuilt if the indexer version changes.

## 4. Viewer performance (long books)

Target: a 1,000-page book stays smooth on a mid-range PC **and** on the Tab S6 Lite (Exynos 9611 / Snapdragon 720G, 4 GB RAM, 2000×1200 screen).

| Technique | What it does |
|---|---|
| **Virtualized pages** | Only visible pages ±1 get DOM nodes and canvases. Everything else is an empty placeholder with the right size, taken from page dimensions read once at open. |
| **Memory-budgeted render cache** | Rendered pages are kept as `ImageBitmap` in an LRU cache with a pixel budget (about 150 MB on PC, about 60 MB on the tablet). Pages leaving the budget are freed with `page.cleanup()`. |
| **Two-stage rendering** | During fast scrolling, show cheap low-res renders (about 0.5× scale). Render at full quality once scrolling settles (~120 ms idle). Cancel renders for pages that scrolled away. |
| **Capped resolution** | Cap rendering at `devicePixelRatio ≤ 2` and keep each canvas under ~16 MP. At high zoom, render **tiles** for the visible area only, not the whole page. |
| **No full text layer** | Equation links are drawn as lightweight hotspots from the index. The PDF.js text layer (used for selecting and copying text) is built only for the focused page, and only when you start selecting. |
| **Lazy file loading** | Large local files are read in byte ranges (`File.slice` via a custom PDF.js range transport) instead of loading the whole file into memory. |
| **Split panes share work** | All panes share one `PDFDocumentProxy` and one render cache. Two panes showing the same page render it once. |

## 5. Page ink (lightweight design)

Long books can collect thousands of strokes, so ink is built so that **cost scales with what's on screen, not with the size of the book.**

### 5.1 Storage
- **One record per page** (`PageInk {bookId, page, strokes}`). Only visible pages' ink is loaded, and ink for pages that scroll away is dropped from memory.
- **Compact binary encoding:** coordinates are stored in page space (independent of zoom) and quantized to integers in 1/10 pt. Points are delta-encoded into an `Int16Array`, with pressure as `Uint8`. That's about 5 bytes per point, versus about 40 in JSON.
- **Point thinning on pen-up:** Ramer–Douglas–Peucker simplification (tolerance about 0.3 pt) usually removes 60–80% of points with no visible change.
- **Debounced saves:** a page's record is written about 1 s after the last stroke, and also when the page leaves the viewport. Nothing is saved per point.
- Ink is **never written into the PDF file** while reading. Exporting an annotated PDF (flattened with `pdf-lib`) is a separate, optional action (v1.x).

### 5.2 Rendering
- **Two layers per visible page:**
  1. **Dry layer:** a canvas holding all finished strokes. It's redrawn only when the zoom changes or a stroke is erased; otherwise a new stroke is just drawn on top.
  2. **Wet layer:** one small overlay canvas on the page being written on, created with `getContext('2d', { desynchronized: true })` for low-latency drawing. Only the stroke in progress is drawn here.
- On pen-up, the stroke is drawn once onto the dry layer and the wet layer is cleared.
- **Smooth input:** use `getCoalescedEvents()` for every pen sample, and `getPredictedEvents()` to make the stroke tip feel faster.
- **Rendered with the page:** when a page is rendered to a bitmap for the cache, its ink is drawn into the same bitmap. Scrolling past annotated pages then costs the same as plain pages.

### 5.3 Editing
- **Fast erasing:** each stroke stores its bounding box, and each page has a coarse grid index of strokes, so the eraser only checks nearby strokes.
- **Tools:** pen, highlighter (drawn behind the text with a multiply blend), stroke eraser, 4 colors, 2 widths, undo/redo per page.
- **Input modes:**
  - **PC:** an ink toggle (`D`) switches the mouse from select/scroll to draw. A Windows pen draws automatically.
  - **Tablet:** the **S Pen always draws, fingers always scroll or zoom** (palm rejection for free). The pen's side button erases.

### 5.4 Performance targets (checked by `bench/`)
- Scrolling: 60 fps on PC, at least 45 fps on the Tab S6 Lite, on a 1,000-page book with 200 inked pages.
- Pen latency: no worse than Samsung Notes plus about 1 frame.
- Memory: under 300 MB total on the tablet.
- Storage: a heavily annotated 1,000-page book under 20 MB of ink.

## 6. Quicksave markers (per book)

- **Drop a marker:** `Alt+M` saves the focused pane's page, scroll position and zoom. It gets an auto name (`p. 74`) and a color, and can be renamed.
- **Jump:** click a chip in the marker bar, or press `Alt+1…9` for the first nine markers.
- **↩ Return** (`Alt+Backspace`) goes back to where you were before the last jump. Pressing it again goes forward to the marker, so you can flip between two pages.
- **What counts as a jump:** marker clicks, equation "Go to" links, table-of-contents clicks and typed page numbers. Normal scrolling does not.
- **Markers sidebar:** rename, recolor, reorder or delete markers.
- **Scope:** markers belong to their own book only.

## 7. Data model

All records have `id` (UUID), `bookId`, `createdAt`, `updatedAt`, `deleted` (tombstone). These fields are what make merging during transfers possible.

```ts
Book             { id, title, fileName, fileSize, fingerprint, sha256, pageCount, pageSizes, lastOpenedAt, indexVersion, folderIds[], handleKey, lastPosition }
EquationIndex    { bookId, indexVersion, entries: {label, page, bbox, confidence}[], style, indexedPages[] }  // regenerable, not transferred
EquationOverride { bookId, label, page, bbox }
EquationNote     { bookId, label, text, ink?: EncodedStrokes }
PageInk          { bookId, page, strokes: EncodedStrokes }   // one record per page
Marker           { bookId, name, colorSlot, order, page, pageOffset, zoom }   // pageOffset: fraction of the page height
ReturnPoint      { bookId, page, pageOffset, zoom }          // local only
Workspace        { bookId, layout: '1'|'2h'|'2v'|'4', panes[], focusedPane, openEquationWindows[] }

// v2: study folders (see §9)
Folder           { name, color, icon, order, lastLayout? }
FolderItem       { folderId, kind: 'book'|'notebook'|'image'|'file', refId, order }
Notebook         { folderId, title, template: 'blank'|'lined'|'grid', pageSize }
NotebookPage     { notebookId, index, strokes: EncodedStrokes, textBoxes[], embeds[] }
Embed            { kind: 'equation'|'snip', bookId, page, bbox, label?, x, y, w, h }  // a link back to the book
StoredFile       { hash, name, mime, size }                  // images and other files; books use Book

// settings: one record per level; the more specific level wins (global → folder → book)
Settings         { scope: 'global'|'folder'|'book', scopeId ('' for global), values: {theme, page, equations, ink, markers, ui, input} (partial) }
```

## 8. Transfer between PC and tablet

- **v1: bundle file.** "Export book data" writes a `.bookdata` file: gzip-compressed, containing notes, ink, markers and crop overrides. In v2 it also carries folders and notebooks. PDF files themselves are optional (off by default), because books are large and usually already on both devices. "Import" merges a bundle, keeping the newest version of each record. In v1 this works PC↔PC and serves as a backup.
- **v2: same bundle, more ways to move it.**
  - **File:** Windows "Send a file via Bluetooth" or Quick Share sends it, and Android opens it through an intent filter.
  - **BLE sync:** the tablet runs a Bluetooth LE GATT server (a Kotlin Capacitor plugin). The Chrome extension connects to it with Web Bluetooth. They exchange summaries of what each has, send only newer records in MTU-sized chunks with a checksum, and merge. A 6-digit pairing code shown on the tablet authenticates the session.
  - **Risk:** Web Bluetooth has to be called from a visible extension page after a click. A 1–2 day check on your PC opens phase v2.4.

## 9. Study folders (v2, Android)

A **folder** is a study subject, such as "Studying Robotics". It holds everything for that subject in one place.

### 9.1 What a folder contains
| Item | Description |
|---|---|
| **Books & PDFs** | Textbooks, papers and lecture slides (as PDF). Each opens in the full reader with equation links, markers and page ink. A book can be in several folders without being copied. |
| **Images** | Photos of the whiteboard, scanned handouts, diagrams. Opened in a simple viewer you can zoom and write on. |
| **Other files** | Stored in the folder (e.g. `.docx`, `.py`, `.m`), opened with an external Android app via the share intent. |
| **Notebooks** | Your own notes: pages you can write on with the S Pen and type on. Templates: blank, lined or grid. |
| **Annotations view** | Generated automatically: every equation note, marker and inked page from all books in the folder. Filter by book or type, and tap any entry to jump to that spot. |

### 9.2 Folder home screen
- A grid of folder cards on the start screen (name, color, item count, last opened).
- Inside a folder: tabs for **Files · Notebooks · Annotations**, sortable and searchable.
- **Adding files:**
  - the "+" button opens the system file picker and accepts several files at once
  - other apps can send files with Android's "Share → Add to folder…"
  - books already in the library can be added too
- Files are copied into app storage, deduplicated by hash. The same book in two folders is stored once.

### 9.3 Book + notebook split screen
- In a folder, **Split** opens any two items side by side. The usual case is a **book on the left and a notebook on the right** (in portrait, top and bottom). Book + book and book + annotations view also work.
- A draggable divider resizes the panes, and double-tapping it makes them 50/50. Each pane has a small picker to swap in another item from the folder.
- **Moving things from the book into the notebook:**
  - **Drag an equation:** dragging it from its window into the notebook inserts an *equation embed* (the cropped image plus a `(3.6) · p. 74` tag). Tapping the embed jumps the book pane to that equation.
  - **Snip:** lasso any area of a book page (a figure, a table) and drop it into the notebook as a linked image.
- **Resume where you left off:** each folder remembers its last split layout and open items.

### 9.4 Performance
- **Notebook pages reuse the PDF machinery:** they're virtualized like PDF pages, store ink per page in the same compact format, and use the same two-layer rendering. A notebook with 300 pages stays as light as a book.
- **Embeds are cheap:** they store only `bookId + page + bbox`. The image is rendered from the book when needed and cached, so notebooks stay small.
- **Two panes, one budget:** both panes share one render cache with the tablet's memory limit, so splitting the screen doesn't double memory use.
- **Light folder screen:** it reads only small item metadata; thumbnails are generated once and cached.

### 9.5 On PC
Because the UI code is shared, the Chrome extension can show folders, notebooks and the book + notebook split after v2 with little extra work (v2.x). Even before that, v1 import/export keeps folder data intact, so nothing made on the tablet is lost when moving data through the PC.

## 10. Design guidelines

Three rules apply to every feature: **comfortable for long reading sessions**, **instant to respond**, and **made to fit the reader**. A feature is not finished until it meets all three.

### 10.1 Eye comfort (long sessions)

**Reading themes**
- The theme recolors the *pages*, not only the UI.
- Presets:

  | Preset | Background | Text |
  |---|---|---|
  | Paper | `#FAF8F3` | `#1F1F1F` |
  | Sepia | `#F4ECD8` | `#4A3B2A` |
  | Dusk | `#2B2A27` | `#DCD6C8` |
  | Night | `#1A1A1A` | `#C8C4BA` |

- No preset uses pure white on pure black. Maximum contrast causes glare and halos on LCD screens such as the Tab S6 Lite.

**Recoloring PDF pages for free**
- Pages are rendered once in their own colors (by PDF.js, off the main thread) and recolored by the GPU when they are drawn: each pixel's lightness is mapped from the theme's text color (black) to its page color (white). Scans are recolored too; photos and figures become theme-tinted, so the per-book "Original colors" switch matters for color-heavy books.
- It costs no CPU pixel processing, so dark mode doesn't slow scrolling, and a theme switch only redraws, never re-renders. (PDF.js 6's own `pageColors` is the same kind of whole-page filter but disables off-main-thread rendering; see `docs/decisions.md`, T1.1.2.)
- A per-book "Original colors" switch covers books whose own colors don't recolor well.

**Ink and highlights follow the theme**
- Strokes store a *palette slot* (ink 1–4, highlight 1–4), not a fixed color. In a dark theme, black ink becomes light automatically.
- Highlighter blending is chosen by theme: `multiply` on light themes, `screen` on dark ones. This keeps highlights readable and never glowing.

**Warmth and dimming**
- A **warm filter** slider (0–50%) adds an amber tint to reduce blue light. It can be scheduled, e.g. to turn on after 20:00.
- An **extra dim** overlay goes below the system's minimum brightness, for reading at night.

**Calm interface**
- Muted, low-contrast toolbars and a single accent color.
- No flashing, and short animations (≤150 ms) that respect "reduce motion".
- **Focus mode** hides all toolbars after 2 s idle; a tap or mouse move brings them back.

**Readable size**
- **Trim margins** crops each page's empty margins, using the text positions we already extract, so the text appears larger at the same zoom.
- The UI font size scales from 90% to 150%.

**Optional break reminder**
- A gentle 20-20-20 nudge, off by default.

**Tablet comfort**
- Keep the screen on while reading.
- Rotation lock.
- A page-turn mode for landscape that avoids constant scrolling.

### 10.2 Responsiveness (feels instant)

**Budgets** (checked in `bench/` and CI; a regression fails the build)

| Interaction | Budget |
|---|---|
| Any tap or keypress → visible response | ≤ 50 ms (target: next frame) |
| Pen down → ink on screen | ≤ 1 frame beyond hardware latency |
| Equation popup on hover or tap | ≤ 100 ms |
| Jump to marker / Return / Go to page | ≤ 100 ms usable preview, ≤ 300 ms sharp |
| Open a book you've read before | ≤ 1 s on PC, ≤ 2 s on tablet (straight to your last page) |
| Switch theme | ≤ 200 ms |
| Main-thread long tasks | none over 50 ms during reading |

**How we meet them**
- **Heavy work stays off the main thread:** PDF parsing and rendering, equation indexing, ink encoding and bundle compression all run in workers. Database writes are async and batched.
- **Scrolling and ink are drawn directly:** they bypass React, and React state never changes per frame. Animations use only `transform` and `opacity`.
- **Prediction instead of waiting:**
  - pre-render pages in the direction of scrolling
  - pre-render low-res versions of every **marker's page and the Return point**, so jumps feel instant
  - pre-crop equations referenced on visible pages, so popups are ready before you hover
- **Instant feedback:**
  - Changes appear immediately and are saved in the background.
  - Placeholders show page-shaped blanks instead of spinners.
  - Nothing waits on a save.
- **Small, fast startup:** modules load only when needed (equation engine, ink, notebooks, settings). The reader's first screen loads with no network requests.
- **Watching for regressions:** a `PerformanceObserver` in development builds logs any long task with its cause.

### 10.3 Customization

Settings exist at three levels: **global → folder (v2) → book**. The more specific level wins.

| Area | Options |
|---|---|
| **Theme** | Presets (Paper, Sepia, Dusk, Night) + custom (page background, text, UI background, accent); follow system light/dark or schedule by time; warm filter and extra dim; per-book "Original colors" |
| **Page layout** | Continuous vertical / horizontal page-turn / single page; two-page spread for landscape (with a cover-page offset); page gap; trim margins (auto or manual); fit width / fit page / remembered zoom per book |
| **Page image** | Brightness, contrast and gamma for washed-out or very thin PDFs (applied in the same render pass, no extra cost) |
| **Equations** | Hover delay; popup vs. side panel; default window size; how many pinned windows before old ones close |
| **Ink** | Pen and highlighter presets (palette slot + width); pressure sensitivity curve; toolbar side (left- or right-handed); PC draw toggle key |
| **Markers** | Color set; whether the marker bar is always visible or auto-hides; key bindings |
| **Interface** | UI font scale; density (comfortable / compact); focus-mode delay; reduce motion |
| **Input** | Remap keyboard shortcuts (PC); tablet gestures (two-finger tap = undo, three-finger tap = Return, …) |

- Settings live in one `Settings` record per level and are included in the export bundle (optional).
- Changes preview live, so a theme can be judged on the actual page before keeping it.

## 11. Roadmap

### v1 — Chrome extension (PC only)

| Phase | Deliverable | Done when |
|---|---|---|
| **1.0 Setup** (½ wk) | Monorepo, lint, Vitest, fixtures from your robotics book, `bench/` harness with §10.2 budgets as CI checks; design tokens (colors, spacing, type) and the settings layers | `pnpm test` and `pnpm bench` run |
| **1.1 Viewer** (2 wk) | MV3 extension, `.pdf` interception, Library page, virtualized viewer with the full performance design from §4; reading themes with GPU page recoloring, warm filter, trim margins | A 1,000-page book opens in < 2 s and scrolls at 60 fps in every theme |
| **1.2 Equation engine** (2 wk) | Progressive indexer, reference parser, Equations sidebar, Ctrl+E search | ≥95% of labels and ≥90% of crops correct on fixture chapters |
| **1.3 Equation windows + text notes** (1–2 wk) | Hover/pinned windows, crop adjustment, text notes | Clicking `(3.6)` shows the correct equation and its note |
| **1.4 Split view + markers** (1–2 wk) | Pane layouts, shared render cache, markers, Return, jump history, workspace restore | Marker → jump → Return lands at the exact spot; reopening restores the panes |
| **1.5 Page ink** (2 wk) | The ink engine from §5 (storage, two-layer rendering, eraser, undo), with mouse and Windows pen input | The §5.4 benchmarks pass on PC |
| **1.6 Tablet browser check** (2 days) | Serve the dev build over the local network and open it in Chrome on the Tab S6 Lite. Measure scrolling, memory and S Pen latency with the *same* code | The numbers are recorded; any problem is fixed or planned before v2 starts |
| **1.7 Customization + export/import** (1–2 wk) | Full settings screen (§10.3) with live preview and per-book overrides; page layout modes and two-page spread; focus mode; shortcut remapping; `.bookdata` bundle; Web Store package (unlisted) | Every §10.3 option is adjustable and keeps all §10.2 budgets |

**"v1 stable" gate (all must hold before starting v2):**
- You've used it for your own reading for **2 weeks** with no data-loss bugs.
- The equation golden tests pass on at least 3 different books.
- The §4, §5.4 and §10.2 performance targets are met on PC, and the CI budget checks are green.
- At least one 2+ hour reading session in your preferred theme with no eye-strain complaints about the app itself.
- No open crash or corruption bugs; export→import round-trips with identical data.

Rough v1 total: **~11–13 weeks part-time.**

### v2 — Android app (Galaxy Tab S6 Lite)

| Phase | Deliverable | Done when |
|---|---|---|
| **2.1 Capacitor shell** (1 wk) | Wrap `reader-ui`, open PDFs from the file picker or other apps, store books in app storage | Books open on the tablet with all v1 features working |
| **2.2 Tablet UX** (1–2 wk) | Touch layout: bottom-sheet equation windows, floating marker bar with a large ↩ Return, draggable split-view divider, pinch zoom; keep-screen-on, rotation lock, extra dim, tablet gestures; §10.2 budgets re-checked on the Tab S6 Lite | Usable one-handed in portrait and landscape; every budget met on the tablet |
| **2.3 S Pen** (1–2 wk) | Pen-only drawing, side-button eraser, pen hover cursor, S Pen handwriting in equation notes, full-rate stylus input in the WebView | Latency target from §5.4 met on the Tab S6 Lite |
| **2.4 Study folders** (1–2 wk) | Folder home, folder items (books, images, other files), multi-file import, "Share → Add to folder", Annotations view | All your Robotics material lives in one folder; tapping an annotation jumps to its spot |
| **2.5 Notebooks + split screen** (2–3 wk) | Notebooks (templates, S Pen + text boxes), book + notebook split with a draggable divider, equation drag-in, snip tool, layout restored per folder | Read on the left, write on the right; tapping an equation embed jumps the book to it |
| **2.6 Transfer** (2 wk) | Bundle import/export via the share sheet (now including folders and notebooks); Web Bluetooth check; BLE sync | Ink and notebooks written on the tablet survive a round trip through Chrome |
| **2.7 Release** (1 wk) | Play Store internal-testing build | Installable from Play |

**Fallback:** if PDF.js page rendering is too slow on the tablet (found in 1.6), replace only the page renderer in the Android app with native PdfRenderer/pdfium bitmaps through a Capacitor plugin. The rest of the UI stays the same.

Rough v2 total: **~10–13 weeks part-time.**

### Later (v1.x / v2.x ideas)
- Folders, notebooks and split screen in the Chrome extension (shared UI, §9.5).
- Export a PDF with your ink flattened into it.
- Search inside your notes.
- Ink thumbnails in the Markers sidebar.

## 12. Testing
- **Unit tests:**
  - label regex, line merging, reference parser (including exclusions and ranges)
  - ink codec round-trips and simplification error bounds
  - bundle merging
- **Golden tests:** expected `{label, page, bbox}` for each fixture page, within a tolerance.
- **Benchmarks (`bench/`):**
  - scripted scroll through a generated 1,000-page PDF that has synthetic ink on 200 pages, measuring frame times and heap size
  - a synthetic stroke stress test (10k strokes on one page)
- **E2E:** Playwright loads the unpacked extension, clicks a reference, checks the window appears, then draws a stroke, reloads, and checks the stroke is still there.
- **v2:** manual testing on the Tab S6 Lite (pressure, side button, palm rejection, rotation), plus a mock-transport test for BLE.
- **v2 folders:**
  - E2E: import 5 files into a folder, split book + notebook, drag an equation in, tap the embed, and check that the book jumped.
  - Benchmark: a 300-page notebook next to a 1,000-page book, measuring scrolling and memory.

## 13. Platform & interface details

### 13.1 Chrome extension specifics
- **Own viewer page:** the extension uses MV3. Chrome's built-in PDF viewer **cannot be scripted**, so the extension provides its own `viewer.html`.
- **Opening PDFs:** the toolbar button opens the current tab's PDF in the reader (`viewer.html?file=<url>`, using `activeTab`). Automatic redirection with `declarativeNetRequest` was considered and declined by the user (2026-11-19): it needs host access to all sites and its install warning.
- **Local files:**
  - The user enables "Allow access to file URLs"; we detect when it's off and explain how to turn it on.
  - Drag-and-drop and "Open file…" work too.
- **Library page:** lists recent books. File handles are kept via the File System Access API.
- **Permissions:**
  - manifest: `activeTab`, `host_permissions: ["file:///*"]` (local PDFs), and optional per-site host access asked at runtime; no broad host access at install
  - Web Bluetooth (v2) needs no manifest permission; it asks the user at runtime
- **CSP:** `extension_pages` allows `'wasm-unsafe-eval'` (for PDF.js decoders and hash-wasm). No remote code.

### 13.2 Desktop UI
- **Equation popups:**
  - Hovering a reference shows a preview after a configurable delay (default 300 ms).
  - **Click** pins it as a floating window. Windows can be dragged and resized, and several can be open; `Esc` closes the topmost one.
- **Ctrl+E** opens equation search: `3.6` → preview, `Enter` → jump, `Shift+Enter` → open its window.
- **Split view:** toolbar buttons for 1 / 2 side-by-side / 2 stacked / 4 panes, with draggable dividers. Markers, Return and ink act on the focused pane.
- **Marker bar:** under the toolbar; colored chips plus **↩ Return**. It hides automatically in focus mode.
- **Sidebar tabs:** Outline · Equations · Notes · Markers.

### 13.3 Tablet UI (v2)
- **Equation windows:** tapping a reference opens a bottom sheet with the equation, a text note and an S Pen canvas. Swipe up for full screen, or pin it as a floating card.
- **Split view:**
  - portrait: two panes stacked with a draggable divider
  - landscape: side by side
  - in folders: book + notebook (§9.3)
- **Marker bar:** floating chips plus a large ↩ Return button within thumb reach.
- **Opening books:** from other apps (intent filter `application/pdf`) or the system file picker. Books are copied into app storage.
