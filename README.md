# Equation-Aware Book Reader

A PDF reader built for **studying textbooks**: equation references become clickable, equations open in floating windows with your notes, and you can write directly on the page. It starts as a **Chrome extension (v1)** and becomes an **Android tablet app (v2)** for the Galaxy Tab S6 Lite. Both share one TypeScript codebase.

> **Status: early development.** The project setup (Phase 1.0) and the storage layer are done: monorepo, platform layer, test fixtures, benchmark harness, themes and settings, IndexedDB schema. The viewer itself (rest of Phase 1.1) is next, so there is no usable reader yet. Progress is tracked in [`IMPLEMENTATION.md`](IMPLEMENTATION.md).

## What it will do

| Feature | What it means |
|---|---|
| **Equation links** | Labels like `(4.43)` are detected automatically, and references like "using (3.6)" become links. Hover to preview, click to pin a window showing the equation cropped from its page. |
| **Equation notes** | A note per equation, typed (v1) or handwritten with the S Pen (v2). |
| **Split view & markers** | The same book in 2–4 panes. Drop quicksave markers and jump between them; **↩ Return** takes you back to where you were. |
| **Page ink** | Pen and highlighter on the page, with a mouse, a Windows pen or the S Pen. Stays fast in 1,000-page books. |
| **Reading comfort** | Paper, Sepia, Dusk and Night themes that recolor the *pages* too, a warm filter, extra dim, trim margins and focus mode. |
| **Study folders (v2)** | One folder per subject, with books, notebooks and every annotation; book + notebook split screen. |
| **Transfer** | Move notes and ink between PC and tablet: an export file in v1, Bluetooth LE sync in v2. |

**Supported PDFs:** digital PDFs, and scanned PDFs that already have an OCR text layer. Scans get extra handling for labels the OCR layer garbled or dropped (see [`docs/ocr-feasibility.md`](docs/ocr-feasibility.md)). The reader never modifies your PDF files: annotations live in the browser's IndexedDB.

## Design goals
- **Fast:** heavy work (PDF rendering, equation indexing, hashing) runs in workers; pages are virtualized; every interaction has a budget (an equation popup in ≤ 100 ms, a marker jump in ≤ 100 ms, no main-thread task over 50 ms), checked by `pnpm bench`.
- **Comfortable for long sessions:** no pure white on pure black, every color comes from the theme, and animations are short and respect reduce-motion.
- **Private and offline:** no network requests at runtime except fetching the PDF you open.

The full product spec is in [`PLAN.md`](PLAN.md).

## Getting started

Requirements: **Node 26** (see `.nvmrc`) and **pnpm 12** (`npm i -g pnpm`; the exact version is pinned in `package.json`).

```sh
pnpm install
pnpm dev          # web harness at http://localhost:5173 (fastest loop for UI work)
pnpm dev:ext      # build the extension in watch mode
```

**Load the extension in Chrome:** run `pnpm dev:ext` (or `pnpm --filter @reader/chrome-ext build`), open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select `apps/chrome-ext/dist`. The toolbar button opens the reader.

### Checks

```sh
pnpm lint         # ESLint (with package-boundary rules) + hard-coded color check
pnpm typecheck    # tsc across the workspace
pnpm test         # Vitest, all packages
pnpm e2e          # Playwright: web harness + unpacked extension
pnpm bench        # performance scenarios vs bench/budgets.json (fails on a budget miss)
pnpm fixtures     # regenerate the synthetic test PDFs
```

Playwright needs its Chromium once: `pnpm exec playwright install chromium`.

## Repository layout

```
packages/core          pure TypeScript, no DOM: equations, layout math, settings, themes, Platform interface
packages/storage       IndexedDB (Dexie) schema and repositories
packages/reader-ui     the React app; reaches the host only through Platform
packages/platform-web  standard-web Platform implementation shared by the browser apps
apps/chrome-ext        Manifest V3 extension
apps/web-harness       plain web page hosting the reader (dev, e2e, benchmarks, tablet check)
bench/                 Playwright performance scenarios + budgets.json
fixtures/synthetic     generated test PDFs with known ground truth
```

Package boundaries are enforced by lint: `core` can't touch the DOM, and only `apps/*` may use `chrome.*` or other platform APIs.

## Documents
- [`PLAN.md`](PLAN.md): product and design spec.
- [`IMPLEMENTATION.md`](IMPLEMENTATION.md): ordered task list with acceptance criteria and progress.
- [`docs/decisions.md`](docs/decisions.md): decisions made along the way, and why.
- [`CLAUDE.md`](CLAUDE.md): working rules for AI coding agents on this repo (also a good summary of the project's rules).

## Test books and copyright
Textbook PDFs belong to their publishers and are **never committed**. Tests use generated PDFs in `fixtures/synthetic/`. Tests that need a real book read it from `fixtures/private/` (gitignored) and are skipped when it's absent.
