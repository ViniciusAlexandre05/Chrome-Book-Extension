# In-app updates from GitHub Releases: starter kit

Everything needed to add "check for updates and install from inside the app" to a Kotlin app
(Android and/or Windows desktop). Releases come from a public GitHub repository. The code is the
tested implementation from Flux, renamed to `com.example.update` / `MyApp`.

**To use it:** copy this whole folder into the other project (for example to
`docs/github-updates/`) and give the agent the prompt below.

## Prompt for the agent

> Add in-app updates from GitHub Releases to this app, using the kit in `docs/github-updates/`.
> Read `docs/github-updates/README.md`, then `GUIDE.md` in full, before writing code.
> Start by asking me the decisions in GUIDE.md section 2 (D1–D6) that you can't answer from the
> project, and wait for my answers. Then follow the steps in README.md in order, and tick the
> checklist in GUIDE.md section 11. Copy the code from `code/`, rename the package and `MyApp`,
> and set the repo owner/name and the manifest file name. Keep the tests from `code/core-test/`
> and make them pass. Don't add background update checks or automatic downloads unless I ask.

## What's in the folder

| Path | What it is |
|---|---|
| `GUIDE.md` | How it works, the decisions to make first, the manifest format, release steps, Android and Windows installs, UI rules, testing, pitfalls, checklist. **Read first.** |
| `code/core/` | Platform-independent logic (pure Kotlin, `java.net` only): HTTP with manual redirects, manifest parser, version ordering, GitHub release source, update checker, resumable SHA-256-checked downloader, user-facing messages. |
| `code/core-test/` | JUnit 5 tests (put `resources/app-release.json` in the test resources) plus `FakeGitHub`, a local HTTP server that imitates github.com and api.github.com (redirects, Range, rate limits). |
| `code/android/` | `ApkInstaller.kt` (PackageInstaller session, result receiver, messages, save to Downloads), `UpdateViewModel.kt` (check, list, download, install, "what's new" after the update), `UpdatesSection.kt` (Material 3 Compose settings section). |
| `code/windows/` | `WindowsInstall.kt` (run mode detection: dev / MSI / portable; PowerShell helper scripts; safe unzip), `UpdateController.kt` (the desktop counterpart of the view model), `Platform.kt` (three small helpers the controller needs). |
| `scripts/release.ps1` | Windows release script: gate, APK + MSI + portable zip, manifest, tag, push, `gh release`. Adjust the paths marked at the top. |
| `scripts/release.sh` | Bash release script for Android-only apps. |

## Steps (in this order)

1. **Decide** D1–D6 with the user (`GUIDE.md` §2). The repo must be public, or there must be a
   public release-only repo, and the Android signing key must be fixed and backed up.
2. **Shared module.** Create a pure-Kotlin JVM module (or a source folder the app already shares)
   with `code/core/*.kt`. Dependencies:
   `org.jetbrains.kotlinx:kotlinx-serialization-json` (tree API only, no plugin) and
   `org.jetbrains.kotlinx:kotlinx-coroutines-core`. Test dependencies: JUnit 5.
   Then set the per-app values:
   - `ReleaseManifest.FILE_NAME` (e.g. `"myapp-release.json"`);
   - the user agent in `UrlConnectionHttp`;
   - the app name in `UpdateMessages`.
3. **Tests.** Copy `code/core-test/*.kt` into the module's tests and run them. All must pass
   before anything else.
4. **Release script.** Adapt `scripts/release.ps1` or `release.sh` (app name, Gradle tasks,
   output paths, manifest file name), then run it with `-DryRun` / `DRY_RUN=1`. Add a test that
   parses the script's real manifest (`readsTheReleaseScriptOutput` shows how).
5. **Android** (if the app has one): copy `code/android/` and follow `GUIDE.md` §6.
   - Add `INTERNET`, `REQUEST_INSTALL_PACKAGES` and the `UpdateInstallReceiver` (`exported="false"`)
     to the manifest.
   - Set `OWNER` / `REPO` in `UpdateViewModel`.
   - Put `UpdatesSection` in Settings. It calls `vm.onResume()` itself, which continues the
     install after the "Install unknown apps" screen.
   - Point the signing config at the fixed key.
6. **Windows** (if the app has one): copy `code/windows/` and follow `GUIDE.md` §7.
   - Set `OWNER` / `REPO` and `UpdateScripts.VENDOR`, which must equal the MSI's vendor/publisher.
   - Generate `BuildInfo.VERSION` from the build.
   - Set `quit` to the app's normal close.
   - Use a per-user MSI with a fixed `upgradeUuid`.
   - Put `portable.txt` next to the .exe in the portable zip only (the release script does this).
   - The settings UI for the PC can be a copy of `UpdatesSection.kt` reading `UpdateController.ui`.
7. **Bootstrap and end-to-end test.** Release the first version with the updater and install it by
   hand. Then release a test pre-release (`1.2.1-test1`) and update to it from inside the app, on
   a real device / PC, checking the user's data survives (`GUIDE.md` §9).
8. **Document** in the app's README and changelog: the first install is by hand, later ones come
   from Settings › Updates.

## Assumptions to check in the target app

- Kotlin with coroutines. On Android, `androidx.lifecycle` ViewModel and Compose Material 3 (only
  the UI file needs Compose; the view model works with Views too). On desktop, Compose
  Desktop + jpackage. Another stack can still use `GUIDE.md`: the manifest, release steps and
  install flows are language-neutral. Port `code/core` with its tests.
- App data lives outside the install folder (Windows), and settings and storage ignore unknown
  keys, so going back to an older version works.
- Releases are tagged `v<version>`, with versions like `1.2.0` / `1.2.1-test1`.
  Android `versionCode` goes up by 1 every release.

## Where it came from

Flux (`ViniciusAlexandre05/Flux`): `core/update`, `app/.../update`, `desktop/.../update`,
`scripts/release.ps1`, with the original plan in `docs/PLAN-updates.md`. This kit is a snapshot
from 2026-12-01; if Flux's updater changes later, refresh `code/` from those folders.
