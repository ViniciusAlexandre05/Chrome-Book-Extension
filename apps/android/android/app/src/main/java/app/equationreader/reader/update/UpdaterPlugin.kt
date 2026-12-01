package app.equationreader.reader.update

import android.app.Application
import app.equationreader.update.ReleaseChoice
import app.equationreader.update.ReleaseManifest
import app.equationreader.update.ReleaseNotes
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * In-app updates for the web UI (mirrored by `apps/android/src/updates.ts`). State changes arrive
 * as `state` events; every method answers at once and the work happens in [AppUpdater].
 */
@CapacitorPlugin(name = "ReaderUpdater")
class UpdaterPlugin : Plugin() {
    private val forward: (UpdateUi) -> Unit = { ui -> notifyListeners("state", ui.toJs()) }

    override fun load() {
        AppUpdater.init(context.applicationContext as Application)
        AppUpdater.addListener(forward)
    }

    override fun handleOnDestroy() {
        AppUpdater.removeListener(forward)
    }

    // Back from "Install unknown apps" or the system install prompt: continue the install.
    override fun handleOnResume() {
        AppUpdater.onResume()
    }

    @PluginMethod
    fun state(call: PluginCall) = call.resolve(AppUpdater.ui.toJs())

    @PluginMethod
    fun check(call: PluginCall) {
        AppUpdater.check(call.getBoolean("includeTest", false) == true)
        call.resolve()
    }

    @PluginMethod
    fun loadVersions(call: PluginCall) {
        AppUpdater.loadVersions(call.getBoolean("includeTest", false) == true)
        call.resolve()
    }

    @PluginMethod
    fun clearResults(call: PluginCall) {
        AppUpdater.clearResults()
        call.resolve()
    }

    @PluginMethod
    fun install(call: PluginCall) {
        val tag = call.getString("tag") ?: return call.reject("tag is required")
        if (AppUpdater.install(tag)) call.resolve() else call.reject("Unknown release $tag: check again first.")
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        AppUpdater.cancel()
        call.resolve()
    }

    @PluginMethod
    fun dismissUpdated(call: PluginCall) {
        AppUpdater.dismissUpdated()
        call.resolve()
    }
}

private fun ReleaseManifest.toJs(publishedAt: String? = null): JSObject {
    val a = android
    return JSObject().apply {
        put("tag", tag)
        put("versionName", a?.versionName ?: tag.removePrefix("v"))
        put("versionCode", a?.versionCode ?: 0)
        put("date", date ?: publishedAt?.take(10))
        put("notes", ReleaseNotes.plain(notes))
        put("size", a?.apk?.size ?: 0L)
        put("prerelease", prerelease)
        changes?.let { c ->
            put("significant", JSArray().apply { c.significant.forEach { put(it) } })
            put("minor", JSArray().apply { c.minor.forEach { put(it) } })
        }
    }
}

private fun ReleaseChoice.toJs(): JSObject = manifest.toJs(entry.publishedAt).apply {
    put("relation", relation.name.lowercase())
}

internal fun UpdateUi.toJs(): JSObject = JSObject().apply {
    put("versionName", versionName)
    put("versionCode", versionCode)
    put("checking", checking)
    put("status", status)
    put("available", available?.toJs())
    put("loadingVersions", loadingVersions)
    put("versions", versions?.let { list -> JSArray().apply { list.forEach { put(it.toJs()) } } })
    put("download", download?.let { JSObject().put("tag", it.tag).put("done", it.done).put("total", it.total) })
    put("installing", installing)
    put("error", error)
    put("info", info)
    put("updatedTo", updatedTo?.let { JSObject().put("version", it.first).put("notes", it.second).put("from", updatedFrom) })
}
