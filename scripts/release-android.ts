/**
 * Releases the Android app to GitHub Releases for the in-app updater (T2.7.1,
 * docs/github-updates/GUIDE.md §5):
 *
 *   node scripts/release-android.ts 0.3.0            # a real release (marked latest)
 *   node scripts/release-android.ts 0.3.1-test1      # a test version (GitHub pre-release)
 *   node scripts/release-android.ts 0.3.0 --dry-run  # build and write everything; no tag, no push
 *
 * Stops at the first failure. Before running: set versionName to the version and bump versionCode
 * by 1 in apps/android/android/app/build.gradle, and add a "## <version>" section to CHANGELOG.md.
 * Needs: JDK 21 (READER_JDK), the Android SDK (ANDROID_HOME or %LOCALAPPDATA%/Android/Sdk), `gh`.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { compareVersions, parseChanges } from '../packages/core/src/updates/changelog.ts';

const ROOT = path.join(import.meta.dirname, '..');
const ANDROID = path.join(ROOT, 'apps', 'android', 'android');
const GRADLE_FILE = path.join(ANDROID, 'app', 'build.gradle');
const BUILT_APK = path.join(
  ANDROID,
  'app',
  'build',
  'outputs',
  'apk',
  'release',
  'app-release.apk',
);
/** Must equal ReleaseManifest.FILE_NAME in the updater module. */
const MANIFEST_NAME = 'reader-release.json';
/**
 * The signing certificate every release must carry (decision D2): a different one means the
 * update can't install over the app on the tablet.
 */
const CERT_SHA256 = 'f17e30995d08b9f2406619eea45f726d152a32552dcef319965cad6281855947';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const version = args.find((a) => !a.startsWith('--')) ?? '';

function fail(message: string): never {
  console.error(`\nrelease: ${message}`);
  process.exit(1);
}

function run(
  cmd: string,
  cmdArgs: string[],
  opts: { cwd?: string; capture?: boolean } = {},
): string {
  const env = { ...process.env };
  if (env.READER_JDK) env.JAVA_HOME = env.READER_JDK;
  // pnpm and apksigner are .cmd/.bat files on Windows and need a shell, which doesn't quote:
  // quote every argument here (none of them contain quotes).
  const shell = process.platform === 'win32' && (cmd === 'pnpm' || cmd.endsWith('.bat'));
  const q = (s: string) => (shell && /[\s&()^]/.test(s) ? `"${s}"` : s);
  const r = spawnSync(q(cmd), cmdArgs.map(q), {
    cwd: opts.cwd ?? ROOT,
    env,
    encoding: 'utf8',
    stdio: opts.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    shell,
  });
  if (r.status !== 0)
    fail(`${cmd} ${cmdArgs.join(' ')} failed${opts.capture ? `:\n${r.stderr}` : ''}`);
  return opts.capture ? r.stdout : '';
}

function step(title: string): void {
  console.log(`\n== ${title}`);
}

// 1. Checks -------------------------------------------------------------------------------------
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(version)) {
  fail('usage: node scripts/release-android.ts <version like 0.3.0 or 0.3.1-test1> [--dry-run]');
}
const prerelease = version.includes('-');
const tag = `v${version}`;

const gradle = readFileSync(GRADLE_FILE, 'utf8');
const gradleName = /versionName "([^"]+)"/.exec(gradle)?.[1];
const gradleCode = Number(/versionCode (\d+)/.exec(gradle)?.[1] ?? NaN);
if (gradleName !== version)
  fail(`app/build.gradle has versionName "${gradleName}", not "${version}"`);

// The newest released version by the app's own order: git's version sort puts "-test1" after
// the release it precedes.
const lastTag = run('git', ['tag', '-l', 'v*'], { capture: true })
  .split('\n')
  .map((t) => t.trim())
  .filter((t) => t && t !== tag)
  .sort((a, b) => compareVersions(b, a))[0];
if (lastTag) {
  const old = run('git', ['show', `${lastTag}:apps/android/android/app/build.gradle`], {
    capture: true,
  });
  const oldCode = Number(/versionCode (\d+)/.exec(old)?.[1] ?? 0);
  if (gradleCode !== oldCode + 1) {
    fail(
      `versionCode must be ${oldCode + 1} (${lastTag} had ${oldCode}), app/build.gradle has ${gradleCode}`,
    );
  }
}

const changelog = existsSync(path.join(ROOT, 'CHANGELOG.md'))
  ? readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')
  : '';
const section = new RegExp(
  `^## ${version.replace(/\./g, '\\.')}\\b[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`,
  'm',
).exec(changelog);
const notes = section?.[1]?.trim() ?? '';
if (!notes) fail(`CHANGELOG.md has no "## ${version}" section with notes`);
// The update log (T2.7.2) shows significant and minor changes separately.
const changes = parseChanges(notes);
if (!changes.structured || changes.significant.length + changes.minor.length === 0) {
  fail(`CHANGELOG.md "## ${version}" needs "### Significant" and/or "### Minor" lists`);
}

if (!dryRun) {
  if (run('git', ['status', '--porcelain'], { capture: true }).trim())
    fail('the working tree is not clean');
  if (run('git', ['tag', '-l', tag], { capture: true }).trim()) fail(`tag ${tag} already exists`);
}

// 2. Gate and build ------------------------------------------------------------------------------
step('lint, typecheck, tests');
run('pnpm', ['lint']);
run('pnpm', ['typecheck']);
run('pnpm', ['test']);
step('updater tests + release APK');
run('pnpm', ['--filter', '@reader/android', 'sync']);
run('node', [path.join(ROOT, 'scripts', 'gradle.ts'), ':updater:test', 'assembleRelease']);

// 3. Real values from the built APK ---------------------------------------------------------------
const sdk = process.env.ANDROID_HOME ?? path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
const buildTools = path.join(sdk, 'build-tools');
const btVersion = readdirSync(buildTools)
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  .at(-1);
if (!btVersion) fail(`no build-tools in ${buildTools}`);
const tool = (name: string) => {
  const base = path.join(buildTools, btVersion, name);
  return (
    [base, `${base}.exe`, `${base}.bat`].find(existsSync) ??
    fail(`${name} not found in ${btVersion}`)
  );
};

const badging = run(tool('aapt2'), ['dump', 'badging', BUILT_APK], { capture: true });
const apkCode = Number(/versionCode='(\d+)'/.exec(badging)?.[1]);
const apkName = /versionName='([^']*)'/.exec(badging)?.[1];
const minSdk = Number(/^(?:minSdkVersion|sdkVersion):'(\d+)'/m.exec(badging)?.[1]);
if (apkName !== version || apkCode !== gradleCode)
  fail(`the APK says ${apkName} (${apkCode}), expected ${version} (${gradleCode})`);

const certs = run(tool('apksigner'), ['verify', '--print-certs', BUILT_APK], { capture: true });
const cert = /SHA-256 digest: ([0-9a-f]{64})/.exec(certs)?.[1];
if (cert !== CERT_SHA256)
  fail(
    `the APK is signed with ${cert ?? 'an unknown key'}, not the release key (see local.properties)`,
  );

// 4. Manifest -----------------------------------------------------------------------------------
const out = path.join(ROOT, 'build', 'release', tag);
mkdirSync(out, { recursive: true });
const apkFile = `Reader-${version}.apk`;
const apkPath = path.join(out, apkFile);
copyFileSync(BUILT_APK, apkPath);
const bytes = readFileSync(apkPath);
const manifest = {
  schema: 1,
  tag,
  date: new Date().toISOString().slice(0, 10),
  notes,
  changes: { significant: changes.significant, minor: changes.minor },
  android: {
    versionCode: apkCode,
    versionName: apkName,
    minSdk,
    asset: apkFile,
    size: statSync(apkPath).size,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  },
};
const manifestPath = path.join(out, MANIFEST_NAME);
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
const notesPath = path.join(out, 'notes.md');
writeFileSync(notesPath, `${notes}\n`);
console.log(`\n${manifestPath}\n${JSON.stringify(manifest.android, null, 2)}`);

// 5. Tag, push, release -------------------------------------------------------------------------
if (dryRun) {
  console.log(
    `\nDry run: built ${apkFile} and ${MANIFEST_NAME} in ${out}. No tag, no push, no release.`,
  );
  process.exit(0);
}
step(`tag ${tag}, push, GitHub release`);
run('git', ['tag', '-a', tag, '-m', `Reader ${version}`]);
run('git', ['push', 'origin', 'HEAD', tag]);
run('gh', [
  'release',
  'create',
  tag,
  apkPath,
  manifestPath,
  '--title',
  `Reader ${version}${prerelease ? ' (test)' : ''}`,
  '--notes-file',
  notesPath,
  prerelease ? '--prerelease' : '--latest',
]);
console.log(`\nReleased ${tag}.`);
