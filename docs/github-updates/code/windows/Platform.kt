package com.example.platform

import java.io.File
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

// The three app-side helpers UpdateController.kt needs. Replace them with your app's own if it
// has equivalents; otherwise these minimal versions are enough.

/** Where the app keeps its data: %APPDATA%\MyApp\ (never the install folder: updates replace it). */
class AppDirs(val root: File) {
    init { root.mkdirs() }

    companion object {
        /** The system property `app.home` overrides the folder (tests use a temp folder). */
        fun default(): AppDirs {
            System.getProperty("app.home")?.let { return AppDirs(File(it)) }
            val base = System.getenv("APPDATA")?.let(::File) ?: File(System.getProperty("user.home"), ".myapp")
            return AppDirs(File(base, "MyApp"))
        }
    }
}

/**
 * The installed version, compared with the manifest's `desktop.version`. Generate it from the
 * build (Flux writes a BuildInfo.kt from `appVersion` in desktop/build.gradle.kts with a small
 * Gradle task) so it can never disagree with the packaged version.
 */
object BuildInfo {
    const val VERSION = "1.0.0"
}

/** Writes through a temporary file and a move, so a crash never leaves half a file. */
fun File.writeAtomically(text: String) {
    parentFile?.mkdirs()
    val tmp = File(parentFile, "$name.tmp")
    tmp.writeText(text, Charsets.UTF_8)
    try {
        Files.move(tmp.toPath(), toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
    } catch (_: AtomicMoveNotSupportedException) {
        Files.move(tmp.toPath(), toPath(), StandardCopyOption.REPLACE_EXISTING)
    }
}
