package app.clefcatch.engine

import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import androidx.core.content.IntentCompat
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class ReceivedFile(
  @Field val uri: String = "",
  @Field val name: String = "",
  /** In bytes, or -1 if unknown. */
  @Field val size: Long = -1
) : Record

/** The files that other apps have passed on, until the app has asked for them. */
internal object ReceivedFiles {
  private val waiting = mutableListOf<Uri>()

  @Volatile var onArrival: (() -> Unit)? = null

  /** Empties the intent, because the app would otherwise look for a screen with the address of the file. */
  fun take(intent: Intent, isRepeated: Boolean) {
    val uris = when (intent.action) {
      Intent.ACTION_VIEW -> listOfNotNull(intent.data)
      Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
      Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
      else -> emptyList()
      // Only what other apps offer, never an address inside the app's own folder.
    }.filter { it.scheme == ContentResolver.SCHEME_CONTENT }
    if (uris.isEmpty()) return
    intent.action = Intent.ACTION_MAIN
    intent.data = null
    if (isRepeated) return
    synchronized(waiting) { waiting += uris }
    onArrival?.invoke()
  }

  fun hand(resolver: ContentResolver): List<ReceivedFile> =
    synchronized(waiting) { waiting.toList().also { waiting.clear() } }.map { describe(it, resolver) }

  private fun describe(uri: Uri, resolver: ContentResolver): ReceivedFile {
    val columns = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
    val found = try {
      resolver.query(uri, columns, null, null, null)?.use { row ->
        if (!row.moveToFirst()) return@use null
        val name = row.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        val size = row.getColumnIndex(OpenableColumns.SIZE)
        ReceivedFile(
          uri.toString(),
          if (name < 0) "" else row.getString(name).orEmpty(),
          if (size < 0 || row.isNull(size)) -1 else row.getLong(size)
        )
      }
    } catch (_: Exception) {
      // The other app may answer with anything. Reading the file will show whether it is there.
      null
    }
    return found ?: ReceivedFile(uri.toString())
  }
}
