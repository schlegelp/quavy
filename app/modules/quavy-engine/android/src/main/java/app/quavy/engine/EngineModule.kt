package app.quavy.engine

import android.app.ActivityManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import androidx.core.app.ShareCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import expo.modules.kotlin.Promise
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
    System.loadLibrary("quavy")
  }

  /** "longest" is the longer side of the photo, in pixels. */
  external fun isSideways(path: String, longest: Int): Boolean
  external fun read(models: String, paths: Array<String>, turns: IntArray, strings: Boolean, listener: ReadingListener): String
  external fun readAhead(models: String, path: String, turns: Int, strings: Boolean, isFirst: Boolean, listener: ReadingListener): String
}

private const val ASK_WHERE = 7401

/**
 * In bytes. With less, reading while the camera is open could make Android close the app, and the photos would be lost.
 * A phone sold with 6 GB reports a little less than that.
 */
private const val ENOUGH_MEMORY = 5_000_000_000L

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

  /** Waits for the place that the user chooses for a new file. */
  private var asking: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("QuavyEngine")
    Events("progress", "heading", "progressAhead", "headingAhead", "received")

    OnCreate { ReceivedFiles.onArrival = { sendEvent("received") } }

    OnDestroy { ReceivedFiles.onArrival = null }

    AsyncFunction("takeReceived") Coroutine { ->
      withContext(Dispatchers.IO) { ReceivedFiles.takeAll(context.contentResolver) }
    }

    AsyncFunction("askWhereToSave") { name: String, promise: Promise ->
      asking?.resolve(null)
      asking = promise
      val ask = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/zip").putExtra(Intent.EXTRA_TITLE, name)
      appContext.throwingActivity.startActivityForResult(ask, ASK_WHERE)
    }

    OnActivityResult { _, result ->
      if (result.requestCode != ASK_WHERE) return@OnActivityResult
      asking?.resolve(result.data?.data?.toString())
      asking = null
    }

    AsyncFunction("saveLibrary") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { saveLibrary(Uri.parse(uri)) }
    }

    AsyncFunction("unpackLibrary") Coroutine { uri: String, folder: String ->
      withContext(Dispatchers.IO) {
        val copy = context.contentResolver.openInputStream(Uri.parse(uri)) ?: throw CodedException("The file cannot be opened.")
        copy.use { LibraryCopy.unpack(it, File(context.filesDir, folder)) }
      }
    }

    AsyncFunction("print") { html: String, name: String, promise: Promise ->
      val activity = appContext.throwingActivity
      activity.runOnUiThread { Print.show(activity, html, name, promise) }
    }

    Function("cancelPrint") {
      appContext.currentActivity?.runOnUiThread { Print.cancel() }
      Unit
    }

    Function("share") { uri: String, type: String -> share(uri, type) }

    AsyncFunction("asJpeg") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { asJpeg(uri) }
    }

    AsyncFunction("openPdf") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { Pdf.open(Uri.parse(uri), context) }
    }

    AsyncFunction("drawPage") Coroutine { pdf: String, number: Int ->
      withContext(Dispatchers.IO) { Pdf.draw(File(pathOf(pdf)), number, context) }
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
            listener(title)
          )
          mapOf("musicXml" to score, "seconds" to (System.nanoTime() - start) / 1e9, "peakMemoryMb" to peakMemoryMb())
        }
      }
    }

    AsyncFunction("readAhead") Coroutine { photo: Photo, title: String, strings: Boolean, isFirst: Boolean ->
      withContext(Dispatchers.Default) {
        reading.withLock {
          isStopped = false
          ReadingService.show(title, 0.0)
          Native.readAhead(models().path, pathOf(photo.uri), photo.turns, strings, isFirst, listener(title, "Ahead"))
        }
      }
    }

    Function("canReadAhead") {
      val memory = ActivityManager.MemoryInfo()
      context.getSystemService(ActivityManager::class.java).getMemoryInfo(memory)
      memory.totalMem >= ENOUGH_MEMORY
    }

    Function("stop") { isStopped = true }

    // Android sets these once when the app starts, by the look of the phone. The app can have another one.
    Function("styleBars") { isNight: Boolean ->
      appContext.currentActivity?.let { activity ->
        activity.runOnUiThread {
          val bars = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
          bars.isAppearanceLightNavigationBars = !isNight
          // Where the clock is hidden, a swipe from the edge shows it for a moment only.
          bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
      }
      Unit
    }

    Function("startWork") { ReadingService.start(context) }

    Function("endWork") { ReadingService.stop() }
  }

  /** The app gets "progress" and "heading", with this ending. */
  private fun listener(title: String, ending: String = "") = object : ReadingListener {
    override fun onProgress(share: Double) {
      // The engine passes this on, and gives up.
      if (isStopped) throw CodedException("Reading was stopped.")
      ReadingService.show(title, share)
      sendEvent("progress$ending", mapOf("share" to share))
    }

    override fun onHeading(json: ByteArray) = sendEvent("heading$ending", mapOf("json" to String(json)))
  }

  private fun saveLibrary(uri: Uri) {
    val resolver = context.contentResolver
    try {
      val file = resolver.openOutputStream(uri, "wt") ?: throw IOException("The file cannot be written.")
      file.use { LibraryCopy.write(context.filesDir, it) }
    } catch (error: Exception) {
      // Half a copy would only look like a safe one.
      runCatching { DocumentsContract.deleteDocument(resolver, uri) }
      throw CodedException("The copy could not be saved. ${error.message.orEmpty()}")
    }
  }

  /**
   * Expo's own function waits until the menu is closed. It never notices if a file from
   * another app is opened meanwhile, and then refuses to share anything until the app is restarted.
   */
  private fun share(uri: String, type: String) {
    val activity = appContext.throwingActivity
    val menu = ShareCompat.IntentBuilder(activity).setType(type).setStream(Uri.parse(uri)).createChooserIntent()
    // Sharing with the app itself makes no sense.
    menu.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(ComponentName(activity, ReceivingActivity::class.java)))
    activity.startActivity(menu)
  }

  private fun isSideways(path: String): Boolean {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, size)
    return Native.isSideways(path, maxOf(size.outWidth, size.outHeight))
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
    try {
      return photo.saveAsJpeg(File.createTempFile("photo", ".jpg", file.parentFile))
    } finally {
      photo.recycle()
    }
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

/** Returns the address of the file. */
internal fun Bitmap.saveAsJpeg(file: File): String {
  val isWhole = file.outputStream().use { compress(Bitmap.CompressFormat.JPEG, 95, it) }
  if (!isWhole) throw CodedException("There is not enough space on this phone.")
  return Uri.fromFile(file).toString()
}
