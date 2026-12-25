package app.clefcatch.engine

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

internal interface ReadingListener {
  fun onProgress(share: Double)

  /** The text above the first staff, as JSON in UTF-8. */
  fun onHeading(json: ByteArray)
}

internal object Native {
  init {
    System.loadLibrary("clefcatch")
  }

  /** "shrink" is 1, 2, 4 or 8, to open large photos at a part of their size. */
  external fun isSideways(path: String, shrink: Int): Boolean
  external fun read(models: String, paths: Array<String>, turns: IntArray, strings: Boolean, listener: ReadingListener): String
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

  @Volatile private var isStopped = false

  override fun definition() = ModuleDefinition {
    Name("ClefcatchEngine")
    Events("progress", "heading", "received")

    OnCreate { ReceivedFiles.onArrival = { sendEvent("received") } }

    OnDestroy { ReceivedFiles.onArrival = null }

    AsyncFunction("takeReceived") Coroutine { ->
      withContext(Dispatchers.IO) { ReceivedFiles.hand(context.contentResolver) }
    }

    Function("share") { uri: String, type: String -> share(uri, type) }

    AsyncFunction("asJpeg") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { asJpeg(uri) }
    }

    AsyncFunction("isSideways") Coroutine { uri: String ->
      withContext(Dispatchers.Default) { isSideways(pathOf(uri)) }
    }

    AsyncFunction("read") Coroutine { photos: List<Photo>, title: String, strings: Boolean ->
      withContext(Dispatchers.Default) {
        reading.withLock {
          isStopped = false
          ReadingService.show(title, 0.0)
          val start = System.nanoTime()
          val score = Native.read(
            models().path,
            photos.map { pathOf(it.uri) }.toTypedArray(),
            photos.map { it.turns }.toIntArray(),
            strings,
            object : ReadingListener {
              override fun onProgress(share: Double) {
                // The engine passes this on, and gives up.
                if (isStopped) throw CodedException("Reading was stopped.")
                ReadingService.show(title, share)
                sendEvent("progress", mapOf("share" to share))
              }

              override fun onHeading(json: ByteArray) = sendEvent("heading", mapOf("json" to String(json)))
            }
          )
          mapOf("musicXml" to score, "seconds" to (System.nanoTime() - start) / 1e9, "peakMemoryMb" to peakMemoryMb())
        }
      }
    }

    Function("stop") { isStopped = true }

    // Android sets these once when the app starts, by the look of the phone. The app can have another one.
    Function("setNightButtons") { isNight: Boolean ->
      appContext.currentActivity?.let { activity ->
        activity.runOnUiThread {
          WindowCompat.getInsetsController(activity.window, activity.window.decorView).isAppearanceLightNavigationBars = !isNight
        }
      }
      Unit
    }

    Function("startWork") { ReadingService.start(context) }

    Function("endWork") { ReadingService.stop() }
  }

  /**
   * Expo's own function waits until the menu is closed. It never notices if a file from
   * another app is opened meanwhile, and then refuses to share anything until the app is restarted.
   */
  private fun share(uri: String, type: String) {
    val activity = appContext.throwingActivity
    // This provider belongs to expo-sharing.
    val shared = FileProvider.getUriForFile(context, "${context.packageName}.SharingFileProvider", File(pathOf(uri)))
    val send = Intent(Intent.ACTION_SEND)
      .setType(type)
      .putExtra(Intent.EXTRA_STREAM, shared)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    val menu = Intent.createChooser(send, null).putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(activity.componentName))
    activity.startActivity(menu)
  }

  /** Another piece may be read at the same time, which needs most of the memory. */
  private fun isSideways(path: String): Boolean {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, size)
    val longest = maxOf(size.outWidth, size.outHeight)
    // The engine looks at 1200 pixels, so twice as many are plenty.
    return Native.isSideways(path, if (longest >= 19200) 8 else if (longest >= 9600) 4 else if (longest >= 4800) 2 else 1)
  }

  private fun pathOf(uri: String) = Uri.parse(uri).path ?: uri

  /** Neither the engine nor the page that shows photos can open HEIC, so let Android convert everything that is not JPEG or PNG. */
  private fun asJpeg(uri: String): String {
    val file = File(pathOf(uri))
    val start = ByteArray(4)
    file.inputStream().use { it.read(start) }
    val isJpeg = start[0] == 0xFF.toByte() && start[1] == 0xD8.toByte()
    val isPng = String(start, 1, 3, Charsets.US_ASCII) == "PNG"
    if (isJpeg || isPng) return uri
    val photo = try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        // Also turns the photo the way it was taken.
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(file)) { decoder, info, _ ->
          decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
          // Some phones take photos of 50 megapixels and more, far more than reading needs.
          decoder.setTargetSampleSize(maxOf(1, maxOf(info.size.width, info.size.height) / 3000))
        }
      } else BitmapFactory.decodeFile(file.path)
    } catch (_: IOException) {
      null
    } ?: throw CodedException("This photo cannot be opened.")
    val converted = File.createTempFile("photo", ".jpg", file.parentFile)
    converted.outputStream().use { photo.compress(Bitmap.CompressFormat.JPEG, 95, it) }
    photo.recycle()
    return Uri.fromFile(converted).toString()
  }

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
