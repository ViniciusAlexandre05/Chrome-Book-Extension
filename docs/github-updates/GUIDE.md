# Guide: in-app updates from GitHub Releases (Android + Windows)

**Audience:** a coding agent adding "check for updates / install from inside the app" to another
app. Read all of it once before writing code; sections 2 and 10 are the ones people skip and
regret.

It describes how Flux does it. The code blocks below are shortened for reading. The complete,
tested files sit next to this guide, already renamed to `com.example.update` / `MyApp`:

| Piece | Files in this folder |
|---|---|
| Shared logic (pure Kotlin, JVM + Android), sections 4.1–4.7 | `code/core/*.kt` |
| Its tests and the fake GitHub server (section 9) | `code/core-test/*.kt` |
| Android install (section 6) | `code/android/ApkInstaller.kt`, `code/android/UpdateViewModel.kt` |
| Windows install (section 7) | `code/windows/WindowsInstall.kt`, `code/windows/UpdateController.kt` |
| Release scripts (section 5) | `scripts/release.ps1` (Windows, Android + PC), `scripts/release.sh` (bash, Android only) |

---

## 1. How it works

```
 developer                         GitHub (public repo)                     the app
 ─────────                         ────────────────────                     ───────
 release script ──builds──▶  Release v1.2.0                     "Check now"
   · runs the tests          ├─ MyApp-1.2.0.apk                    │
   · builds APK / MSI / zip  ├─ MyApp-1.2.0-windows.msi            ▼
   · sha256 + size of each   ├─ MyApp-1.2.0-windows-portable.zip  GET …/releases/latest/download/app-release.json
   · writes the manifest ──▶ └─ app-release.json  ◀───────────────  (plain download link: no API, no rate limit)
   · tag, push, gh release                                         │ newer than installed?
                                                                   ▼
                                                                download the asset (resume with Range,
                                                                check size + SHA-256)
                                                                   │
                                                  Android: PackageInstaller session → system prompt
                                                  Windows: write a PowerShell helper, quit, helper
                                                           runs msiexec / swaps the folder, restarts the app
```

The key idea is the **manifest** (`app-release.json`). The release script attaches it to every
release and writes the facts the app needs into it: which file belongs to which platform, its
version, its size and its SHA-256. The app never guesses from file names or tag names.

Design rules Flux settled on, and why:
- **Only goes online when the user asks** ("Check now", or opening the version list). There's no
  background check and no automatic download. Background checks add permissions, battery and
  privacy questions, and Flux is a bench tool that's often offline. Add a background check only if
  the user wants one.
- **Any released version can be installed**, not just the newest, so the user can go back after a
  bad release.
- **Test versions** are GitHub *pre-releases*. They're hidden unless "Show test versions" is on.
  That's how you test the updater itself before a real release.
- **The core logic is shared and pure Kotlin.** Only "how to install a file" differs per platform.

---

## 2. Decisions to make with the user before any code

Ask these. Each one changes the code or is expensive to change later.

| # | Question | Notes |
|---|---|---|
| D1 | **Where do the releases live, and is it public?** | The app must read releases without a token: a token in the app can be pulled out of the APK. Options: make the repo public, or create a public *release-only* repo (no source, just releases) and have the release script upload there. Before making a repo public, check the history for secrets and private data. |
| D2 | **Android signing key** | Android installs an update over the app **only if it's signed with the same key and has a higher `versionCode`**. Pick the key now and keep it forever: back it up and point the build at the backup. Switching keys later means an uninstall, which deletes the app's data. Debug keys work, but a debug key is per machine: build on another PC and updates break. |
| D3 | **When to check** | On demand only (recommended), or also in the background. |
| D4 | **Test channel?** | Pre-releases behind a switch (recommended: it's the only way to test an update end to end). |
| D5 | **Windows: MSI, portable zip, or both?** | Each needs its own install path (section 7). |
| D6 | **Older versions** | On Android a downgrade needs an uninstall (data loss), so Flux only saves the older APK to Downloads and explains the steps. On Windows going back works (uninstall, then install). |

**Bootstrap:** the first version that contains the updater must be installed by hand. Plan a
first release with the updater, then a test pre-release to update to.

---

## 3. The manifest

One JSON file per release, attached as an asset under a fixed name. Flux's format (schema 1):

```json
{
  "schema": 1,
  "tag": "v1.2.0",
  "date": "2026-11-26",
  "notes": "- **New thing**: what it does.\n- Fixed …",
  "android": {
    "versionCode": 12, "versionName": "1.2.0", "minSdk": 28,
    "asset": "MyApp-1.2.0.apk", "size": 61867379,
    "sha256": "3f1c…64 lowercase hex…"
  },
  "desktop": {
    "version": "1.2.0",
    "msi":      { "asset": "MyApp-1.2.0-windows.msi",          "size": 101234567, "sha256": "…" },
    "portable": { "asset": "MyApp-1.2.0-windows-portable.zip", "size": 100234567, "sha256": "…" }
  }
}
```

Rules:
- `android` or `desktop` may be missing (a release for one platform only). The app skips
  releases that have nothing for its platform.
- **`schema`:** the app refuses manifests newer than it understands, with "this release needs a
  newer app, update by hand once". Bump it only for incompatible changes. Adding keys is not
  one: parsers ignore unknown keys.
- `prerelease` is **not** in the file. It comes from GitHub's release flag.
- `notes` is the CHANGELOG section for that version. The app shows it as "what's new" after
  updating (stripped of Markdown, see `ReleaseNotes.plain` in section 4.6).
- The asset name must be a bare file name (no `/` or `\`). The parser enforces this, because the
  name becomes a local file name.

---

## 4. Shared core (pure Kotlin: copy and rename the package)

Dependencies: `kotlinx-serialization-json` (the JSON tree API only, no plugin) and
`kotlinx-coroutines-core`. There are no Android imports, so the same module serves Android, the
JVM desktop app and the tests. Configure two things per app: the repo (`owner`, `repo`) and
`ReleaseManifest.FILE_NAME`.

### 4.1 HTTP (the only network access, so tests can replace it)

```kotlin
class HttpResponse(val code: Int, val headers: Map<String, String>, val body: InputStream,
                   private val onClose: () -> Unit = {}) : Closeable {
    fun text(): String = body.use { it.readBytes().toString(Charsets.UTF_8) }
    override fun close() { runCatching { body.close() }; onClose() }
}

fun interface Http { fun get(url: String, headers: Map<String, String>): HttpResponse }

class UrlConnectionHttp(private val userAgent: String = "MyApp-updater") : Http {
    override fun get(url: String, headers: Map<String, String>): HttpResponse {
        try {
            var target = URL(url)
            // GitHub's download links redirect to another host. Follow redirects by hand so the
            // Range header goes along, and accept only http(s) targets.
            repeat(6) {
                val c = target.openConnection() as HttpURLConnection
                c.instanceFollowRedirects = false
                c.connectTimeout = 15_000; c.readTimeout = 30_000
                c.setRequestProperty("User-Agent", userAgent)   // GitHub's API requires one
                headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
                val code = c.responseCode
                if (code in 300..399) {
                    val loc = c.getHeaderField("Location") ?: throw UpdateException(Failure.HTTP, "redirect without location")
                    c.disconnect()
                    target = URL(target, loc)
                    if (target.protocol != "https" && target.protocol != "http") throw UpdateException(Failure.HTTP, "bad redirect")
                    return@repeat
                }
                val h = c.headerFields.filterKeys { it != null }.mapKeys { it.key.lowercase() }
                    .mapValues { it.value.lastOrNull().orEmpty() }
                val body = (if (code >= 400) c.errorStream else c.inputStream) ?: ByteArrayInputStream(ByteArray(0))
                return HttpResponse(code, h, body) { c.disconnect() }
            }
            throw UpdateException(Failure.HTTP, "too many redirects")
        } catch (e: UpdateException) { throw e
        } catch (e: IOException) { throw UpdateException(Failure.OFFLINE, e.message, e) }
    }
}
```

### 4.2 Failures and messages (every text the user sees, in one place)

```kotlin
enum class Failure { OFFLINE, RATE_LIMITED, NO_RELEASE, BAD_MANIFEST, NEWER_FORMAT, HTTP, SIZE_MISMATCH, CHECKSUM, STORAGE }

class UpdateException(val failure: Failure, detail: String? = null, cause: Throwable? = null) :
    Exception(detail ?: failure.name, cause)

object UpdateMessages {
    fun of(e: UpdateException) = of(e.failure, e.message)
    fun of(f: Failure, detail: String? = null): String = when (f) {
        Failure.OFFLINE -> "No connection to GitHub. Check the network and try again."
        Failure.RATE_LIMITED -> "GitHub is limiting requests from this network for now. Try again in an hour."
        Failure.NO_RELEASE -> "No release with an update file was found on GitHub."
        Failure.BAD_MANIFEST -> "The release information on GitHub could not be read" + (detail?.let { " ($it)" } ?: "") + "."
        Failure.NEWER_FORMAT -> "This release needs a newer version of the app to install. Update by hand from GitHub once."
        Failure.HTTP -> "GitHub answered with an error" + (detail?.let { " ($it)" } ?: "") + ". Try again later."
        Failure.SIZE_MISMATCH, Failure.CHECKSUM -> "The download was damaged and was deleted. Try again."
        Failure.STORAGE -> "Not enough space to save the update" + (detail?.let { " ($it)" } ?: "") + "."
    }
}
```

### 4.3 Manifest parser (tolerant: a missing part is `null`, unknown keys are ignored)

```kotlin
data class Asset(val name: String, val size: Long, val sha256: String)
data class AndroidRelease(val versionCode: Int, val versionName: String, val minSdk: Int, val apk: Asset)
data class DesktopRelease(val version: String, val msi: Asset?, val portable: Asset?)

data class ReleaseManifest(val schema: Int, val tag: String, val date: String?, val notes: String,
                           val android: AndroidRelease?, val desktop: DesktopRelease?, val prerelease: Boolean = false) {
    companion object {
        const val FILE_NAME = "app-release.json"   // ← per app
        const val SCHEMA = 1

        fun parse(text: String, prerelease: Boolean = false): ReleaseManifest {
            val root = try { Json.parseToJsonElement(text.removePrefix("\uFEFF")).jsonObject }   // PowerShell may write a BOM
                       catch (e: Exception) { throw UpdateException(Failure.BAD_MANIFEST, "not JSON: ${e.message}") }
            val schema = root.int("schema") ?: throw UpdateException(Failure.BAD_MANIFEST, "no schema")
            if (schema > SCHEMA) throw UpdateException(Failure.NEWER_FORMAT, "schema $schema")
            val tag = root.str("tag") ?: throw UpdateException(Failure.BAD_MANIFEST, "no tag")
            val android = (root["android"] as? JsonObject)?.let { a ->
                val code = a.int("versionCode") ?: return@let null
                val name = a.str("versionName") ?: return@let null
                val apk = asset(a.str("asset"), a) ?: return@let null
                AndroidRelease(code, name, a.int("minSdk") ?: 1, apk)
            }
            val desktop = (root["desktop"] as? JsonObject)?.let { d ->
                val version = d.str("version") ?: return@let null
                fun part(k: String) = (d[k] as? JsonObject)?.let { asset(it.str("asset"), it) }
                DesktopRelease(version, part("msi"), part("portable")).takeIf { it.msi != null || it.portable != null }
            }
            return ReleaseManifest(schema, tag, root.str("date"), root.str("notes").orEmpty(), android, desktop, prerelease)
        }

        private fun asset(name: String?, o: JsonObject): Asset? {
            val size = o.long("size") ?: return null
            val sha = o.str("sha256")?.lowercase()?.takeIf { it.matches(Regex("[0-9a-f]{64}")) } ?: return null
            return Asset(name?.takeIf { it.isNotBlank() && '/' !in it && '\\' !in it } ?: return null, size, sha)
        }
    }
}

internal fun JsonObject.str(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
internal fun JsonObject.int(k: String) = (this[k] as? JsonPrimitive)?.intOrNull
internal fun JsonObject.long(k: String) = (this[k] as? JsonPrimitive)?.longOrNull
internal fun JsonObject.bool(k: String) = (this[k] as? JsonPrimitive)?.booleanOrNull
```

### 4.4 Versions (`1.2.10 > 1.2.9`, `1.2 == 1.2.0`, `1.3.0-test1 < 1.3.0`, `test2 < test10`)

Android compares `versionCode` only. This class is for the desktop app, which has no
`versionCode`, and for sorting versions in lists.

```kotlin
data class Version(val numbers: List<Int>, val suffix: String? = null) : Comparable<Version> {
    override fun compareTo(other: Version): Int {
        for (i in 0 until maxOf(numbers.size, other.numbers.size)) {
            val c = numbers.getOrElse(i) { 0 }.compareTo(other.numbers.getOrElse(i) { 0 })
            if (c != 0) return c
        }
        return when {
            suffix == other.suffix -> 0
            suffix == null -> 1            // a release beats its own test versions
            other.suffix == null -> -1
            else -> compareSuffix(suffix, other.suffix)
        }
    }
    override fun toString() = numbers.joinToString(".") + (suffix?.let { "-$it" } ?: "")

    companion object {
        private val pattern = Regex("""^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.]+))?$""")
        fun parse(text: String): Version? {
            val m = pattern.matchEntire(text.trim()) ?: return null
            return Version(m.groupValues[1].split('.').map { it.toIntOrNull() ?: return null }, m.groupValues[2].ifEmpty { null })
        }
        private fun compareSuffix(a: String, b: String): Int {
            val ra = Regex("""^(.*?)(\d*)$""").matchEntire(a)!!; val rb = Regex("""^(.*?)(\d*)$""").matchEntire(b)!!
            val c = ra.groupValues[1].compareTo(rb.groupValues[1]); if (c != 0) return c
            return (ra.groupValues[2].toLongOrNull() ?: 0).compareTo(rb.groupValues[2].toLongOrNull() ?: 0)
        }
    }
}
```

### 4.5 Reading releases from GitHub

Two GitHub endpoints, used on purpose:
- **Newest full release:** `https://github.com/<o>/<r>/releases/latest/download/<FILE_NAME>`.
  This is a plain download link with **no API rate limit**. "Latest" skips pre-releases and drafts.
- **All releases** (version list, test versions): `https://api.github.com/repos/<o>/<r>/releases?per_page=50`.
  Without a token the API allows **60 requests an hour per IP**. Call it only when the user asks
  for the list or has test versions on. Recognise the limit (403 with
  `x-ratelimit-remaining: 0`, or 429) and say so instead of "error".

```kotlin
data class ReleaseEntry(val tag: String, val name: String, val prerelease: Boolean, val publishedAt: String?,
                        val notes: String, val manifestUrl: String?)   // null: release made before the updater

interface ReleaseSource {
    fun latest(): ReleaseManifest
    fun all(): List<ReleaseEntry>
    fun manifest(entry: ReleaseEntry): ReleaseManifest
    fun assetUrl(tag: String, asset: Asset): String
}

class GitHubReleaseSource(private val owner: String, private val repo: String, private val http: Http,
                          private val web: String = "https://github.com", private val api: String = "https://api.github.com") : ReleaseSource {
    override fun latest() = ReleaseManifest.parse(fetch("$web/$owner/$repo/releases/latest/download/${ReleaseManifest.FILE_NAME}"))

    override fun all(): List<ReleaseEntry> {
        val text = fetch("$api/repos/$owner/$repo/releases?per_page=50", mapOf("Accept" to "application/vnd.github+json"))
        val list = runCatching { Json.parseToJsonElement(text) as JsonArray }.getOrNull()
            ?: throw UpdateException(Failure.HTTP, "unexpected release list")
        return list.mapNotNull { it as? JsonObject }.filter { it.bool("draft") != true }.mapNotNull { r ->
            val tag = r.str("tag_name") ?: return@mapNotNull null
            val manifest = (r["assets"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }
                .firstOrNull { it.str("name") == ReleaseManifest.FILE_NAME }?.str("browser_download_url")
            ReleaseEntry(tag, r.str("name") ?: tag, r.bool("prerelease") == true, r.str("published_at"), r.str("body").orEmpty(), manifest)
        }
    }

    override fun manifest(entry: ReleaseEntry) =
        ReleaseManifest.parse(fetch(entry.manifestUrl ?: throw UpdateException(Failure.NO_RELEASE)), prerelease = entry.prerelease)

    override fun assetUrl(tag: String, asset: Asset) = "$web/$owner/$repo/releases/download/$tag/${asset.name}"

    private fun fetch(url: String, headers: Map<String, String> = emptyMap()): String = http.get(url, headers).use { r ->
        when {
            r.code == 200 -> r.text()
            r.code == 404 -> throw UpdateException(Failure.NO_RELEASE)
            r.code == 429 || (r.code == 403 && r.headers["x-ratelimit-remaining"] == "0") -> throw UpdateException(Failure.RATE_LIMITED)
            else -> throw UpdateException(Failure.HTTP, "HTTP ${r.code}")
        }
    }
}
```

### 4.6 Deciding what to offer (the only platform-specific bit is `Platform`)

```kotlin
sealed interface UpdateState {
    data object UpToDate : UpdateState
    data class Available(val release: ReleaseManifest) : UpdateState
    data class Failed(val failure: Failure, val message: String) : UpdateState
}
enum class Relation { NEWER, INSTALLED, OLDER }
data class ReleaseChoice(val entry: ReleaseEntry, val manifest: ReleaseManifest, val relation: Relation)

interface Platform {
    fun versionOf(m: ReleaseManifest): Comparable<*>?        // null: nothing for this platform
    fun relation(m: ReleaseManifest): Relation
    fun compatible(m: ReleaseManifest): Boolean = true
}

class AndroidPlatform(private val installedCode: Int, private val sdk: Int) : Platform {
    override fun versionOf(m: ReleaseManifest) = m.android?.versionCode
    override fun relation(m: ReleaseManifest) = m.android!!.versionCode.let {
        when { it > installedCode -> Relation.NEWER; it == installedCode -> Relation.INSTALLED; else -> Relation.OLDER } }
    override fun compatible(m: ReleaseManifest) = (m.android?.minSdk ?: Int.MAX_VALUE) <= sdk
}

class DesktopPlatform(private val installed: Version) : Platform {
    override fun versionOf(m: ReleaseManifest) = m.desktop?.version?.let(Version::parse)
    override fun relation(m: ReleaseManifest) = Version.parse(m.desktop!!.version)!!.let {
        when { it > installed -> Relation.NEWER; it == installed -> Relation.INSTALLED; else -> Relation.OLDER } }
}

/** Blocking: call from Dispatchers.IO. */
class UpdateChecker(private val source: ReleaseSource, private val platform: Platform) {
    fun check(includeTest: Boolean): UpdateState = try {
        val best = (if (!includeTest) latestFull() else null) ?: newestFromList(includeTest)
        if (best != null && platform.relation(best) == Relation.NEWER) UpdateState.Available(best) else UpdateState.UpToDate
    } catch (e: UpdateException) { UpdateState.Failed(e.failure, UpdateMessages.of(e)) }

    fun list(includeTest: Boolean, max: Int = 30): List<ReleaseChoice> = source.all().asSequence()
        .filter { it.manifestUrl != null && (includeTest || !it.prerelease) }.take(max)
        .mapNotNull { e -> runCatching { source.manifest(e) }.getOrNull()?.let { e to it } }
        .filter { (_, m) -> platform.versionOf(m) != null && platform.compatible(m) }
        .map { (e, m) -> ReleaseChoice(e, m, platform.relation(m)) }.toList()

    private fun latestFull(): ReleaseManifest? = try {
        source.latest().takeIf { platform.versionOf(it) != null && platform.compatible(it) }
    } catch (e: UpdateException) {
        if (e.failure == Failure.NO_RELEASE) null else throw e   // newest release may predate the updater
    }

    @Suppress("UNCHECKED_CAST")
    private fun newestFromList(includeTest: Boolean): ReleaseManifest? {
        val entries = source.all().filter { it.manifestUrl != null && (includeTest || !it.prerelease) }.take(10)
        val manifests = entries.mapNotNull { e ->
            try { source.manifest(e) } catch (x: UpdateException) {
                if (x.failure == Failure.OFFLINE || x.failure == Failure.RATE_LIMITED) throw x else null }
        }.filter { platform.versionOf(it) != null && platform.compatible(it) }
        return manifests.maxWithOrNull { a, b -> (platform.versionOf(a) as Comparable<Any>).compareTo(platform.versionOf(b)!!) }
            ?: if (entries.isEmpty()) throw UpdateException(Failure.NO_RELEASE) else null
    }
}

/** CHANGELOG Markdown → plain text: drops ** and `, turns headings into lines, joins wrapped lines. */
object ReleaseNotes {
    fun plain(markdown: String): String {
        val out = mutableListOf<String>()
        for (raw in markdown.replace("\r", "").lines()) {
            val line = raw.replace("**", "").replace("`", "")
            when {
                line.isBlank() -> if (out.lastOrNull()?.isNotEmpty() == true) out += ""
                line.startsWith("#") -> out += line.trimStart('#', ' ')
                raw.startsWith(" ") && !line.trimStart().startsWith("- ") && out.lastOrNull()?.isNotEmpty() == true ->
                    out[out.lastIndex] = out.last() + " " + line.trim()
                else -> out += line.trimEnd()
            }
        }
        return out.joinToString("\n").trim()
    }
}
```

### 4.7 Downloader (resume, size check, SHA-256, never leaves a damaged file)

```kotlin
class Downloader(private val http: Http) {
    suspend fun download(url: String, dest: File, asset: Asset, onProgress: (Long, Long) -> Unit = { _, _ -> }): File =
        withContext(Dispatchers.IO) {
            if (dest.isFile && dest.length() == asset.size && sha256(dest) == asset.sha256) { onProgress(asset.size, asset.size); return@withContext dest }
            dest.parentFile?.mkdirs()
            val part = File(dest.path + ".part")
            if (part.length() > asset.size) part.delete()
            if (part.length() < asset.size) fetch(url, part, asset.size, onProgress)
            onProgress(part.length(), asset.size)
            if (part.length() < asset.size) throw UpdateException(Failure.OFFLINE, "download interrupted")  // keep .part: next try resumes
            if (sha256(part) != asset.sha256) { part.delete(); throw UpdateException(Failure.CHECKSUM) }
            dest.delete()
            if (!part.renameTo(dest)) throw UpdateException(Failure.STORAGE, "rename failed")
            dest
        }

    private suspend fun fetch(url: String, part: File, total: Long, onProgress: (Long, Long) -> Unit) {
        val start = part.length()
        http.get(url, if (start > 0) mapOf("Range" to "bytes=$start-") else emptyMap()).use { r ->
            val append = when (r.code) {
                206 -> true
                200 -> false                                              // server ignored Range: start over
                416 -> { part.delete(); return fetch(url, part, total, onProgress) }
                404 -> throw UpdateException(Failure.NO_RELEASE)
                else -> throw UpdateException(Failure.HTTP, "HTTP ${r.code}")
            }
            var done = if (append) start else 0L
            try {
                FileOutputStream(part, append).use { out ->
                    val buf = ByteArray(64 * 1024); var lastReport = 0L
                    while (true) {
                        coroutineContext.ensureActive()                     // cancel = cancel the coroutine
                        val n = r.body.read(buf); if (n < 0) break
                        out.write(buf, 0, n); done += n
                        if (done > total) throw UpdateException(Failure.SIZE_MISMATCH, "more than $total bytes")
                        if (done - lastReport >= 256 * 1024) { onProgress(done, total); lastReport = done }
                    }
                }
            } catch (e: UpdateException) { part.delete(); throw e
            } catch (e: IOException) {
                val disk = e.message.orEmpty().let { "ENOSPC" in it || it.contains("space", ignoreCase = true) }
                throw UpdateException(if (disk) Failure.STORAGE else Failure.OFFLINE, e.message, e)
            }
        }
    }

    companion object {
        fun sha256(f: File): String {
            val md = MessageDigest.getInstance("SHA-256")
            f.inputStream().use { i -> val b = ByteArray(64 * 1024); while (true) { val n = i.read(b); if (n < 0) break; md.update(b, 0, n) } }
            return md.digest().joinToString("") { "%02x".format(it) }
        }
    }
}
```

---

## 5. Releasing (the script is half the feature)

Flux uses `scripts/release.ps1`. Any language works if the script does these steps **in this
order** and stops at the first failure:

1. **Checks:** the version string is valid (`1.2.0` or `1.2.0-test1`), and a test release has a
   suffix. The version in the build files matches (Android `versionName`, plus `versionCode`
   bumped by 1). The CHANGELOG has a `## <version>` section. The working tree is clean and the tag
   doesn't exist yet.
2. **Build and test:** `clean test lint assembleRelease` (or whatever the app's gate is), plus the
   desktop packages.
3. **Read the real values from the built files, not from the build script.** For the APK, use
   `aapt2 dump badging` (versionCode, versionName, minSdk) and `apksigner verify --print-certs`.
   Print the certificate SHA-256 and compare it with the one from earlier releases: a changed key
   means updates will fail.
4. **Write the manifest** with `size` and lowercase `sha256` for each asset. Use UTF-8; a BOM is
   fine because the parser strips it.
5. **Tag, push, release:** `gh release create <tag> <assets…> app-release.json --title … --notes-file …`
   with `--prerelease` for test versions and `--latest` for real ones.
   Use `--notes-file`, not `--notes`, because Windows PowerShell 5.1 mangles quotes in native arguments.
6. Offer `-DryRun` (build and write everything, no tag or push) and per-platform switches.

A minimal bash version of steps 3–5 for an Android-only app:

```bash
set -euo pipefail
V="$1"; TAG="v$V"; OUT="build/release/$TAG"; mkdir -p "$OUT"
APK="$OUT/MyApp-$V.apk"; cp app/build/outputs/apk/release/app-release.apk "$APK"
B="$("$BUILD_TOOLS/aapt2" dump badging "$APK")"
CODE=$(sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" <<<"$B" | head -1)
NAME=$(sed -n "s/.*versionName='\([^']*\)'.*/\1/p" <<<"$B" | head -1)
MINSDK=$(sed -n "s/^\(minSdkVersion\|sdkVersion\):'\([0-9]*\)'.*/\2/p" <<<"$B" | head -1)
[ "$NAME" = "$V" ] || { echo "APK says $NAME, not $V"; exit 1; }
"$BUILD_TOOLS/apksigner" verify --print-certs "$APK" | grep 'SHA-256'
NOTES=$(awk -v v="## $V" 'index($0,v)==1{f=1;next} /^## /{f=0} f' CHANGELOG.md)
jq -n --arg tag "$TAG" --arg date "$(date +%F)" --arg notes "$NOTES" --arg name "$NAME" \
      --argjson code "$CODE" --argjson minSdk "$MINSDK" --arg asset "$(basename "$APK")" \
      --argjson size "$(stat -c %s "$APK")" --arg sha "$(sha256sum "$APK" | cut -d' ' -f1)" \
  '{schema:1, tag:$tag, date:$date, notes:$notes,
    android:{versionCode:$code, versionName:$name, minSdk:$minSdk, asset:$asset, size:$size, sha256:$sha}}' \
  > "$OUT/app-release.json"
printf '%s\n' "$NOTES" > "$OUT/notes.md"
git tag -a "$TAG" -m "MyApp $V" && git push origin HEAD "$TAG"
gh release create "$TAG" "$APK" "$OUT/app-release.json" --title "MyApp $V" --notes-file "$OUT/notes.md" \
  $([[ "$V" == *-* ]] && echo --prerelease || echo --latest)
```

---

## 6. Android install

### 6.1 Manifest and build

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
<application …>
    <receiver android:name=".update.UpdateInstallReceiver" android:exported="false" />
</application>
```

Signing (D2): point the build at the backed-up key through `local.properties`, which is never
committed:

```kotlin
signingConfigs { getByName("debug") { localProps.getProperty("myapp.keystore")?.let { storeFile = file(it) } } }
```

There's no `FileProvider` and no storage permission: download into `cacheDir/updates/` and
install through the `PackageInstaller` session API.

### 6.2 Installer, result receiver, events

```kotlin
sealed interface InstallEvent {
    data object WaitingForUser : InstallEvent
    data class Finished(val status: Int, val message: String?) : InstallEvent
}
object InstallEvents {
    private val flow = MutableSharedFlow<InstallEvent>(extraBufferCapacity = 8)
    val events: SharedFlow<InstallEvent> get() = flow
    fun post(e: InstallEvent) { flow.tryEmit(e) }
}

class UpdateInstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            val confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
            if (confirm != null) {
                context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))   // system "Update this app?" prompt
                InstallEvents.post(InstallEvent.WaitingForUser); return
            }
        }
        InstallEvents.post(InstallEvent.Finished(status, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)))
    }
}

object ApkInstaller {
    fun install(context: Context, apk: File) {                 // call off the main thread
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName); setSize(apk.length())
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("update.apk", 0, apk.length()).use { out -> apk.inputStream().use { it.copyTo(out, 256 * 1024) }; session.fsync(out) }
            val intent = Intent(context, UpdateInstallReceiver::class.java).setPackage(context.packageName)
            // MUTABLE is required: the installer adds the status extras to this intent.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            session.commit(PendingIntent.getBroadcast(context, id, intent, flags).intentSender)
        }
    }

    fun message(status: Int, detail: String?): String = when (status) {
        PackageInstaller.STATUS_SUCCESS -> "Update installed."
        PackageInstaller.STATUS_FAILURE_ABORTED -> "Update cancelled. Nothing was changed."
        PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ->
            "Android refused the update: it is signed with a different key than the installed app."
        PackageInstaller.STATUS_FAILURE_STORAGE -> "Not enough space to install the update."
        PackageInstaller.STATUS_FAILURE_BLOCKED -> "Android blocked the install" + (detail?.let { " ($it)" } ?: "") + "."
        PackageInstaller.STATUS_FAILURE_INVALID -> "The downloaded file is not a valid app. Try again."
        else -> "Android could not install the update" + (detail?.let { " ($it)" } ?: "") + "."
    }
}
```

### 6.3 The flow in the view model (an `AndroidViewModel`, so a download survives screen changes)

```kotlin
private val source = GitHubReleaseSource(OWNER, REPO, UrlConnectionHttp())
private val downloader = Downloader(UrlConnectionHttp())
private val dir = File(app.cacheDir, "updates")
private val code = PackageInfoCompat.getLongVersionCode(app.packageManager.getPackageInfo(app.packageName, 0)).toInt()
private fun checker() = UpdateChecker(source, AndroidPlatform(code, Build.VERSION.SDK_INT))

fun check(includeTest: Boolean) = viewModelScope.launch {
    val s = withContext(Dispatchers.IO) { checker().check(includeTest) }   // UpToDate / Available / Failed
    /* update UI state */
}

fun install(m: ReleaseManifest) { job = viewModelScope.launch {
    val a = m.android ?: return@launch
    try {
        val file = downloader.download(source.assetUrl(m.tag, a.apk), File(dir, a.apk.name), a.apk) { done, total -> /* progress */ }
        if (a.versionCode < code) { /* older: saveToDownloads + explain "uninstall first, data is lost" */ return@launch }
        prefs.edit().putInt("pending_notes_code", a.versionCode).putString("pending_notes", m.notes).apply()
        startInstall(file)
    } catch (e: CancellationException) { /* "Download stopped; the next try continues" */ throw e
    } catch (e: UpdateException) { /* show UpdateMessages.of(e) */ }
} }

private fun startInstall(apk: File) {
    if (!ctx.packageManager.canRequestPackageInstalls()) {
        pending = apk     // one-time "Install unknown apps" permission; continue in onResume()
        ctx.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return
    }
    viewModelScope.launch(Dispatchers.IO) { ApkInstaller.install(ctx, apk) }
}

/** Call from Activity.onResume(). */
fun onResume() { val apk = pending ?: return; if (ctx.packageManager.canRequestPackageInstalls()) startInstall(apk) }
```

**"What's new" after the update.** Android kills and restarts the app, so the view model can't
show anything afterwards. Instead, save the notes before installing. On start-up, compare the
stored `last_version_code` with the current one. If it went up, show the saved notes once,
delete `cacheDir/updates`, and store the new code:

```kotlin
val last = prefs.getInt("last_version_code", 0)
if (last in 1 until code) {
    val notes = prefs.getString("pending_notes", null).takeIf { prefs.getInt("pending_notes_code", 0) == code }
    /* show "Updated to <versionName>" + ReleaseNotes.plain(notes.orEmpty()) once */
    dir.deleteRecursively()
}
if (last != code) prefs.edit().putInt("last_version_code", code).apply()
```

**Older versions:** Android refuses a lower `versionCode`. Download the file and copy it to the
public Downloads folder (MediaStore, Android 10+), then explain: "uninstall the app (this deletes
its data), then open that file".

---

## 7. Windows install (Compose Desktop / jpackage; the ideas apply to any Windows app)

A running program can't overwrite its own files. The app downloads the file, writes a small
**PowerShell helper script**, starts it detached, and quits. The helper waits for the app's process
to end, installs, and starts the app again. On its next start the app reads the helper's log and
reports the result.

### 7.1 Find out how the app was started

```kotlin
enum class RunKind { DEV, MSI, PORTABLE }
data class RunMode(val kind: RunKind, val exe: File?) {
    val dir get() = exe?.absoluteFile?.parentFile
    val canInstall get() = kind != RunKind.DEV && exe != null
    fun assetOf(m: ReleaseManifest) = if (kind == RunKind.PORTABLE) m.desktop?.portable else m.desktop?.msi

    companion object {
        const val PORTABLE_MARKER = "portable.txt"     // the release script puts it next to the .exe in the zip only
        fun detect(): RunMode {
            val exe = System.getProperty("jpackage.app-path")?.let(::File)                       // jpackage launcher
                ?: ProcessHandle.current().info().command().orElse(null)?.let(::File)
                    ?.takeIf { it.name.lowercase().let { n -> n.endsWith(".exe") && n != "java.exe" && n != "javaw.exe" } }
                ?: return RunMode(RunKind.DEV, null)                                              // gradlew run: check only
            return RunMode(if (File(exe.absoluteFile.parentFile, PORTABLE_MARKER).exists()) RunKind.PORTABLE else RunKind.MSI, exe)
        }
    }
}
```

Use a `Platform` that also requires the right file for this run mode:
`class WindowsPlatform(v: Version, private val mode: RunMode) : Platform by DesktopPlatform(v) { override fun compatible(m: ReleaseManifest) = mode.assetOf(m) != null }`.

### 7.2 Helper for the MSI (what the generated `update.ps1` looks like)

```powershell
$ErrorActionPreference = 'Continue'
$log = 'C:\Users\me\AppData\Local\MyApp\updates\update.log'
function Write-Log([string]$m) { Add-Content -LiteralPath $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m) -Encoding UTF8 }
Wait-Process -Id 12345 -Timeout 120 -ErrorAction SilentlyContinue     # the app's PID
Start-Sleep -Milliseconds 500
Write-Log 'Updating MyApp 1.2.0 -> 1.3.0 (MSI)'
# Only when going back, or when the numeric versions are equal (see pitfalls): uninstall first.
$roots = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall')
$codes = @(Get-ChildItem -LiteralPath $roots -ErrorAction SilentlyContinue | Where-Object {
    $p = Get-ItemProperty -LiteralPath $_.PSPath -ErrorAction SilentlyContinue
    $_.PSChildName -like '{*}' -and $p.DisplayName -eq 'MyApp' -and $p.Publisher -eq 'My Name'
} | ForEach-Object { $_.PSChildName })
foreach ($c in $codes) { Start-Process msiexec.exe -ArgumentList @('/x', $c, '/passive', '/norestart') -Wait }
$a = @('/i', '"C:\…\MyApp-1.3.0-windows.msi"', '/passive', '/norestart', 'INSTALLDIR="C:\…\MyApp"', '/l*', '"C:\…\msiexec.log"')
$p = Start-Process -FilePath 'msiexec.exe' -ArgumentList $a -Wait -PassThru
if ($p.ExitCode -eq 0 -or $p.ExitCode -eq 3010) { Write-Log 'OK' }
elseif ($p.ExitCode -eq 1602) { Write-Log 'FAILED: the installer was cancelled.' }
elseif ($p.ExitCode -eq 1618) { Write-Log 'FAILED: another installation was running. Try again later.' }
else { Write-Log ('FAILED: the Windows installer stopped with code ' + $p.ExitCode + '.') }
if (Test-Path -LiteralPath 'C:\…\MyApp.exe') { Start-Process -FilePath 'C:\…\MyApp.exe' }
```

Build it in Kotlin as text, quoting every path as a PowerShell single-quoted literal
(`fun q(s: String) = "'" + s.replace("'", "''") + "'"`). That makes it testable: unit tests can
read the script, and parse or run it against temp folders. Flux's generator is
`UpdateScripts.msi` in `desktop/.../update/WindowsInstall.kt`.

### 7.3 Helper for the portable folder

Unzip the new version into a staging folder **next to** the current folder, rejecting zip entries
that escape it (zip slip: compare canonical paths). Then the helper:
1. waits for the PID;
2. renames `MyApp` to `MyApp.old-<from>`, retrying for ~20 s because Windows keeps files locked
   briefly after exit;
3. moves the staged folder to `MyApp`, and if that fails, renames the old folder back;
4. deletes the staging folder, logs `OK` or `FAILED: …`, and starts the app.

On the next start the app deletes `*.old-*` and leftover staging folders. This works the same for
newer and older versions. Flux's generator is `UpdateScripts.portable`, and its unzip is
`unzipPortable`.

### 7.4 Hand-over and the next start

```kotlin
val ps1 = File(updatesDir, "update.ps1")
ps1.writeText("\uFEFF" + script, Charsets.UTF_8)        // BOM: Windows PowerShell 5.1 reads non-ASCII paths right
writeState(mapOf("last_version" to installed, "pending_to" to to, "pending_notes" to notes))
ProcessBuilder("powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", ps1.path)
    .redirectErrorStream(true).redirectOutput(File(updatesDir, "update-output.txt")).start()
quit()    // close the app the normal way (save window state, etc.)
```

On start-up, if `pending_to` is set:
- if it equals the running version, show "Updated to X" with the notes and delete the downloads;
- otherwise show "The update to X did not finish: <last FAILED line of update.log>. Y is still installed".

Either way, clear `pending_to`.

Where things live: put downloads, the script and the log in `%LOCALAPPDATA%\MyApp\updates` (not
the roaming profile), and the state file with the app's settings. **App data must never live in
the install folder**, or an MSI upgrade or a folder swap deletes it.

---

## 8. UI guidelines

- **One "Updates" section in Settings:**
  - the installed version;
  - **Check now**, with a status line ("Up to date · checked 14:05", or the error message);
  - the **Show test versions** switch, which clears earlier results when toggled;
  - **All versions…**, a list with a version, date, "test" tag and Newer / Installed / Older for each.
  On the PC, also put **Help › Check for updates…** in the menu bar.
- **An available update shows its notes and one button**, Install (Android) or "Install and
  restart" (PC).
- **Progress shows MB done / total, with Cancel.** Cancelling keeps the `.part` file, and the
  message says the next try continues from there.
- **Explain each one-time Android step in one sentence before it happens** ("Allow MyApp to
  install apps, then come back: the update continues").
- **Show "what's new" once after a successful update.** Don't show it on every start.
- **Development builds can check but not install.** Say so instead of failing silently.
- **Errors are sentences about what to do**, not exception text (see `UpdateMessages`).

---

## 9. Testing

**Unit tests (JVM, fast)** run against a **fake GitHub**: a local `com.sun.net.httpserver.HttpServer`
(JDK built-in, no dependency) that serves:
- the release list;
- `releases/latest/download/<file>`, redirecting like GitHub does;
- assets, honouring `Range`.

It also has switches to ignore Range, cut a download short, or answer with the rate-limit 403.
Point `GitHubReleaseSource(web = fake.base, api = fake.base + "/api")` at it. Flux's is
`core/update/src/test/.../FakeGitHub.kt`. Cover:
- **Versions:** ordering (`1.2.10 > 1.2.9`, `-test1 < release`, `test2 < test10`).
- **Manifest:** both parts, a missing part, unknown keys ignored, broken JSON, a newer `schema`,
  the BOM, and the real output of the release script.
- **Choosing a release:** the newest full release is offered only when newer; releases without
  this platform's part, or needing a newer `minSdk`, are skipped; pre-releases appear only with
  the switch; the list gets the right relations.
- **Failures:** offline and rate-limited produce the right messages.
- **Downloads:** redirect followed and hash checked; resume after a cut; start over when Range is
  ignored; a damaged file is deleted; an existing complete file isn't downloaded again.
- **Windows:** the generated scripts pass PowerShell's parser. The portable swap really runs on
  temp folders: the old folder is renamed, the new one moved in, and a failed move is rolled back.

**End to end (by hand, once per platform):**
1. Release version N (with the updater) and install it by hand.
2. Release N+1 as a test pre-release.
3. In the app, turn on test versions, check, install, and confirm. Check that the app restarts on
   N+1 **with its data intact** and shows "what's new" once.
4. Try "go back" on the PC.

---

## 10. Pitfalls Flux ran into, and the rules they led to

1. **The signing key is permanent** (D2). Print the certificate digest in every release and compare it.
2. **The private repo trap:** the app can't read a private repo without a token, and a token in
   the app leaks. Decide D1 first.
3. **Never auto-download.** A 60–100 MB file on a metered network is a bad surprise.
4. **Use `releases/latest/download/…` for the common path.** The REST API is limited to 60
   requests an hour per IP without a token, and a whole office can share one IP.
5. **The download link redirects to another host.** Follow redirects yourself so `Range` is kept,
   and refuse non-http(s) targets.
6. **Verify the size *and* SHA-256 before installing.** Write to `.part` and rename only when it
   checks out.
7. **`PendingIntent` for the install result must be `FLAG_MUTABLE`** on Android 12+. Otherwise the
   status extras never arrive.
8. **"Install unknown apps" is per app and asked once.** Continue the install in `onResume`, not
   in a callback.
9. **jpackage MSIs only carry numeric versions.** `1.4.0-test1` and `1.4.0` both become MSI
   `1.4.0`, and Windows treats installing one over the other as a repair or no-op. It also refuses
   downgrades. Uninstall first in both cases, finding the product code in the registry uninstall
   keys by DisplayName + Publisher. (The `WindowsInstaller.Installer` COM object is blocked by
   Constrained Language Mode on locked-down PCs.)
10. **Pass `INSTALLDIR`** to msiexec when the installer lets the user choose a folder. Otherwise
    the update installs a second copy in the default folder.
11. **Use a per-user MSI** (`perUserInstall = true`), so no administrator prompt appears and the
    helper can run unattended.
12. **Unsigned executables** may be blocked by Windows Application Control or SmartScreen on some
    PCs. The updater can't fix that; document it.
13. **Windows PowerShell 5.1 specifics:**
    - write scripts as UTF-8 **with BOM**;
    - pass release notes to `gh` with `--notes-file`;
    - under `$ErrorActionPreference = 'Stop'`, git/gh progress on stderr becomes an error, so use
      `Continue` around them.
14. **Keep the manifest writer and the parser in step.** Add a test that parses the script's real
    output, and bump `schema` only for breaking changes.
15. **Older app versions must still open newer data.** Going back works only if settings and
    storage ignore unknown keys. Check this before offering "install an older version".

---

## 11. Checklist for an agent adding this to an app

- [ ] Decisions D1–D6 agreed with the user (section 2), written in the project docs.
- [ ] Release script: checks, build + tests, real values from the built files, manifest, tag,
      `gh release`, `-DryRun`, pre-release flag. A dry run has been done.
- [ ] Shared core copied: package renamed, `FILE_NAME`, owner/repo and user agent set, message
      texts adapted to the app's name.
- [ ] Unit tests with the fake GitHub pass.
- [ ] Android: two permissions, the receiver, `ApkInstaller`, the unknown-sources round trip,
      "what's new" after the update, older versions saved to Downloads.
- [ ] Windows: run-mode detection, the helper scripts and their tests, the result shown on the
      next start, cleanup of downloads and old folders.
- [ ] UI: the Updates section (section 8).
- [ ] Bootstrap release installed by hand, then a test pre-release installed from inside the app,
      on a real device and PC, with data intact.
- [ ] README / CHANGELOG say how to install the first version by hand and that later updates
      come from inside the app.
