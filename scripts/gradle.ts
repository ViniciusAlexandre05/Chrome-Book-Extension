/**
 * Runs the Android Gradle wrapper (`apps/android/android`) on any OS: `node scripts/gradle.ts
 * assembleDebug`. Capacitor 8 compiles with Java 21: set READER_JDK to a JDK 21 home when the
 * default JAVA_HOME is older.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const dir = path.join(import.meta.dirname, '..', 'apps', 'android', 'android');
const wrapper = path.join(dir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const env = { ...process.env };
if (env.READER_JDK) env.JAVA_HOME = env.READER_JDK;

const result = spawnSync(process.platform === 'win32' ? `"${wrapper}"` : wrapper, process.argv.slice(2), {
  cwd: dir,
  env,
  stdio: 'inherit',
  // .bat files need a shell on Windows; quote the path (it may contain spaces).
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
