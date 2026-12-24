package app.clefcatch.engine

import android.content.Context
import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

internal fun interface ProgressListener {
  fun onProgress(share: Double)
}

internal object Native {
  init {
    System.loadLibrary("clefcatch")
  }

  external fun isSideways(path: String): Boolean
  external fun read(models: String, paths: Array<String>, turns: IntArray, listener: ProgressListener): String
}

class Photo : Record {
  @Field val uri: String = ""

  /** Quarter turns clockwise that make the photo upright. */
  @Field val turns: Int = 0
}

class EngineModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  /** Reading needs a lot of memory, so never do it twice at the same time. */
  private val reading = Mutex()

  override fun definition() = ModuleDefinition {
    Name("ClefcatchEngine")
    Events("progress")

    AsyncFunction("isSideways") Coroutine { uri: String ->
      withContext(Dispatchers.Default) { Native.isSideways(pathOf(uri)) }
    }

    AsyncFunction("read") Coroutine { photos: List<Photo> ->
      withContext(Dispatchers.Default) {
        reading.withLock {
          val start = System.nanoTime()
          val score = Native.read(
            models().path,
            photos.map { pathOf(it.uri) }.toTypedArray(),
            photos.map { it.turns }.toIntArray()
          ) { share -> sendEvent("progress", mapOf("share" to share)) }
          mapOf("musicXml" to score, "seconds" to (System.nanoTime() - start) / 1e9, "peakMemoryMb" to peakMemoryMb())
        }
      }
    }
  }

  private fun pathOf(uri: String) = Uri.parse(uri).path ?: uri

  /** The models are packed inside the app. The engine needs them as files, so unpack them once per version. */
  private fun models(): File {
    val version = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
    val folder = File(context.noBackupFilesDir, "models")
    val marker = File(folder, "version")
    if (marker.exists() && marker.readText() == version.toString()) return folder
    folder.deleteRecursively()
    folder.mkdirs()
    for (name in context.assets.list("models").orEmpty()) {
      context.assets.open("models/$name").use { from -> File(folder, name).outputStream().use { from.copyTo(it) } }
    }
    marker.writeText(version.toString())
    return folder
  }

  /** The most memory the whole app has used since it started. */
  private fun peakMemoryMb(): Int =
    File("/proc/self/status").readLines().firstOrNull { it.startsWith("VmHWM") }
      ?.filter { it.isDigit() }?.toIntOrNull()?.div(1024) ?: 0
}
