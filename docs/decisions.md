# Decisions

Decisions made during implementation. Newest at the bottom. Format: date · task · decision · why.

## 2026-11-16 · T1.0.1 · Toolchain versions
- **Node 26 (LTS)** via winget; `.nvmrc` = `26`. Node 26 no longer bundles corepack, so pnpm is installed with `npm i -g pnpm` and pinned through `packageManager` in `package.json` (`pnpm@12.21.0`).
- **TypeScript pinned to `~6.0`**, not 7.x. TS 7 (the native Go compiler) is "latest", but `typescript-eslint` 8.x requires `typescript <6.1` because it needs the JS compiler API. Revisit once typescript-eslint supports TS 7.
- **Vitest projects** (`test.projects`) replace the deprecated `vitest.workspace` file. An inline `scripts` project covers repo tooling at the root, so Vitest has at least one project on an empty repo.

## 2026-11-16 · T1.0.1 · Git workflow
- `main` holds an initial docs-only commit. Each task gets its own branch `t<id>-<slug>`; when a task is done it is fast-forward-merged into `main` locally (nothing is pushed). The next task branches from `main`.
- The screenshot of a textbook page in the repo root is gitignored (`/Screenshot*.png`): it shows copyrighted book content.
