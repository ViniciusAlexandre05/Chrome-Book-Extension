package app.equationreader.reader.update

import android.app.Application
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.pm.PackageInfoCompat
import app.equationreader.update.AndroidPlatform
import app.equationreader.update.Downloader
import app.equationreader.update.GitHubReleaseSource
import app.equationreader.update.ReleaseChoice
import app.equationreader.update.ReleaseManifest
import app.equationreader.update.ReleaseNotes
import app.equationreader.update.UpdateChecker
import app.equationreader.update.UpdateException
import app.equationreader.update.UpdateMessages
import app.equationreader.update.UpdateState
import app.equationreader.update.UrlConnectionHttp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.DateFormat
import java.util.Date
import java.util.concurrent.CopyOnWriteArrayList

data class DownloadUi(val tag: String, val done: Long, val total: Long)

/** What the web UI shows (mirrored by `UpdateState` in packages/core/src/platform.ts). */
data class UpdateUi(
    val versionName: String,
    val versionCode: Int,
    val checking: Boolean = false,
    /** "Up to date · checked 14:05". */
    val status: String? = null,
    val available: ReleaseManifest? = null,
    val loadingVersions: Boolean = false,
    val versions: List<ReleaseChoice>? = null,
    val download: DownloadUi? = null,
    /** Android's install prompt is up. */
    val installing: Boolean = false,
    val error: String? = null,
    val info: String? = null,
    /** Shown once after an in-app update: version name and what's new. */
    val updatedTo: Pair<String, String>? = null,
    /** The version updated from (T2.7.2: the log shows every version in between); null if unknown. */
    val updatedFrom: String? = null,
)

/**
 * In-app updates from GitHub Releases (T2.7.1, docs/github-updates/GUIDE.md §6). Goes online only when
 * the user asks; downloads into the app cache, checks size + SHA-256, installs with Android's
 * package installer. App-wide (not per activity), so a download survives the WebView reloading.
 */
object AppUpdater {
    /** Releases come from this public repository (decision D1, docs/decisions.md T2.7.1). */
    const val OWNER = "ViniciusAlexandre05"
    const val REPO = "Chrome-Book-Extension"
    private const val KEY_LAST_CODE = "last_version_code"
    private const val KEY_LAST_NAME = "last_version_name"
    private const val KEY_NOTES = "pending_notes"
    private const val KEY_NOTES_CODE = "pending_notes_code"

    private lateinit var app: Application
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val listeners = CopyOnWriteArrayList<(UpdateUi) -> Unit>()
    private var job: Job? = null
    /** Downloaded APK waiting for "Install unknown apps" to be allowed. */
    private var pending: File? = null
    /** The install session waiting for Android's answer, or -1. */
    private var session = -1
    private var code = 0

    @Volatile
    var ui: UpdateUi = UpdateUi("?", 0)
        private set

    private val source by lazy { GitHubReleaseSource(OWNER, REPO, UrlConnectionHttp()) }
    private val downloader by lazy { Downloader(UrlConnectionHttp()) }
    private val dir get() = File(app.cacheDir, "updates")
    private val prefs get() = app.getSharedPreferences("app_update", 0)

    /** Idempotent: the plugin calls it on every load. */
    fun init(application: Application) {
        if (::app.isInitialized) return
        app = application
        val installed = app.packageManager.getPackageInfo(app.packageName, 0)
        code = PackageInfoCompat.getLongVersionCode(installed).toInt()
        var state = UpdateUi(installed.versionName ?: "?", code)
        // First start after an in-app update: say so once, with the notes saved before installing.
        val last = prefs.getInt(KEY_LAST_CODE, 0)
        if (last in 1 until code) {
            val notes = prefs.getString(KEY_NOTES, null).takeIf { prefs.getInt(KEY_NOTES_CODE, 0) == code }
            state = state.copy(
                updatedTo = state.versionName to ReleaseNotes.plain(notes.orEmpty()),
                updatedFrom = prefs.getString(KEY_LAST_NAME, null),
            )
            dir.deleteRecursively()
        }
        if (last != code || prefs.getString(KEY_LAST_NAME, null) != state.versionName) {
            prefs.edit().putInt(KEY_LAST_CODE, code).putString(KEY_LAST_NAME, state.versionName).apply()
        }
        ui = state
        scope.launch {
            InstallEvents.events.collect { e ->
                when (e) {
                    InstallEvent.WaitingForUser -> set { it.copy(installing = true) }
                    is InstallEvent.Finished -> set {
                        session = -1
                        val ok = e.status == PackageInstaller.STATUS_SUCCESS
                        it.copy(
                            installing = false,
                            error = if (ok) null else ApkInstaller.message(e.status, e.message),
                            info = if (ok) ApkInstaller.message(e.status, null) else it.info,
                        )
                    }
                }
            }
        }
    }

    fun addListener(l: (UpdateUi) -> Unit) { listeners += l }
    fun removeListener(l: (UpdateUi) -> Unit) { listeners -= l }

    private fun set(f: (UpdateUi) -> UpdateUi) {
        ui = f(ui)
        val now = ui
        listeners.forEach { it(now) }
    }

    private fun checker() = UpdateChecker(source, AndroidPlatform(code, Build.VERSION.SDK_INT))

    fun check(includeTest: Boolean) {
        if (job?.isActive == true) return
        set { it.copy(checking = true, error = null, info = null) }
        job = scope.launch {
            val s = withContext(Dispatchers.IO) { checker().check(includeTest) }
            val time = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date())
            set {
                when (s) {
                    UpdateState.UpToDate -> it.copy(checking = false, available = null, status = "Up to date · checked $time")
                    is UpdateState.Available -> it.copy(checking = false, available = s.release, status = null)
                    is UpdateState.Failed -> it.copy(checking = false, error = s.message)
                }
            }
        }
    }

    fun loadVersions(includeTest: Boolean) {
        if (job?.isActive == true) return
        set { it.copy(loadingVersions = true, error = null, info = null) }
        job = scope.launch {
            try {
                val list = withContext(Dispatchers.IO) { checker().list(includeTest) }
                set {
                    it.copy(
                        loadingVersions = false,
                        versions = list,
                        info = if (list.isEmpty()) "No versions with in-app install yet." else it.info,
                    )
                }
            } catch (e: UpdateException) {
                set { it.copy(loadingVersions = false, error = UpdateMessages.of(e)) }
            }
        }
    }

    /** The test-version switch changed: earlier results may be wrong now. */
    fun clearResults() = set { it.copy(available = null, versions = null, status = null, error = null, info = null) }

    fun dismissUpdated() = set { it.copy(updatedTo = null, updatedFrom = null) }

    /** The release with this tag, from the last check or version list. */
    private fun find(tag: String): ReleaseManifest? =
        ui.available?.takeIf { it.tag == tag } ?: ui.versions?.firstOrNull { it.manifest.tag == tag }?.manifest

    /**
     * Newer: download and install. Older: download and save to Downloads (Android can't downgrade
     * in place without an uninstall, which deletes the app's data). False: unknown tag.
     */
    fun install(tag: String): Boolean {
        val m = find(tag) ?: return false
        val a = m.android ?: return false
        if (job?.isActive == true) return true
        val older = a.versionCode < code
        set { it.copy(error = null, info = null, download = DownloadUi(m.tag, 0, a.apk.size)) }
        job = scope.launch {
            try {
                val file = downloader.download(source.assetUrl(m.tag, a.apk), File(dir, a.apk.name), a.apk) { done, total ->
                    scope.launch { set { s -> if (s.download?.tag == m.tag) s.copy(download = DownloadUi(m.tag, done, total)) else s } }
                }
                set { it.copy(download = null) }
                if (older) {
                    val saved = withContext(Dispatchers.IO) { ApkInstaller.saveToDownloads(app, file, a.apk.name) }
                    set {
                        it.copy(
                            info = if (saved) {
                                "Saved ${a.apk.name} to Downloads. To go back to ${a.versionName}: export a backup, " +
                                    "uninstall Reader (this deletes its notes, ink and markers), then open that file."
                            } else {
                                "Saving to Downloads needs Android 10 or newer."
                            },
                        )
                    }
                    return@launch
                }
                prefs.edit().putInt(KEY_NOTES_CODE, a.versionCode).putString(KEY_NOTES, m.notes).apply()
                startInstall(file)
            } catch (e: CancellationException) {
                set { it.copy(download = null, info = "Download stopped. What arrived is kept; the next try continues from there.") }
                throw e
            } catch (e: UpdateException) {
                set { it.copy(download = null, error = UpdateMessages.of(e)) }
            }
        }
        return true
    }

    fun cancel() { job?.cancel() }

    private fun canInstall() = Build.VERSION.SDK_INT < 26 || app.packageManager.canRequestPackageInstalls()

    private fun startInstall(apk: File) {
        if (!canInstall()) {
            // One-time Android permission ("Install unknown apps"); continues in onResume.
            pending = apk
            set { it.copy(info = "Allow Reader to install apps (Android asks once), then come back: the update continues.") }
            app.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${app.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            return
        }
        pending = null
        set { it.copy(installing = true, info = null) }
        scope.launch {
            try {
                session = withContext(Dispatchers.IO) { ApkInstaller.install(app, apk) }
            } catch (e: Exception) {
                set { it.copy(installing = false, error = "Android could not start the install (${e.message}).") }
            }
        }
    }

    /**
     * Play Protect can end an install without the session reporting back (seen on the tablet):
     * the UI would stay "installing" with every button disabled. Shortly after coming back, a
     * session Android no longer knows means it ended without a result.
     */
    private fun checkDroppedSession() {
        if (!ui.installing || session < 0) return
        val id = session
        scope.launch {
            delay(2_000) // the result broadcast can arrive just after the resume
            if (session != id || !ui.installing) return@launch
            if (app.packageManager.packageInstaller.getSessionInfo(id) == null) {
                session = -1
                set { it.copy(installing = false, error = "The update was not installed. $PLAY_PROTECT_HINT") }
            }
        }
    }

    /** Back from Android's settings or install prompt. */
    fun onResume() {
        if (!::app.isInitialized) return
        checkDroppedSession()
        val apk = pending ?: return
        if (canInstall()) {
            startInstall(apk)
        } else {
            pending = null
            set { it.copy(info = "Reader may not install apps yet. Allow it in Android's settings, or tap Install again.") }
        }
    }
}
