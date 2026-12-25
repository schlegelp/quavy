package app.clefcatch.engine

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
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

  fun add(uris: List<Uri>) {
    if (uris.isEmpty()) return
    synchronized(waiting) { waiting += uris }
    onArrival?.invoke()
  }

  fun takeAll(resolver: ContentResolver): List<ReceivedFile> =
    synchronized(waiting) { waiting.toList().also { waiting.clear() } }.map { describe(it, resolver) }

  private fun describe(uri: Uri, resolver: ContentResolver): ReceivedFile {
    var name = ""
    var size = -1L
    try {
      val columns = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
      resolver.query(uri, columns, null, null, null)?.use { row ->
        if (!row.moveToFirst()) return@use
        val nameAt = row.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        val sizeAt = row.getColumnIndex(OpenableColumns.SIZE)
        if (nameAt >= 0) name = row.getString(nameAt).orEmpty()
        if (sizeAt >= 0 && !row.isNull(sizeAt)) size = row.getLong(sizeAt)
      }
      if (size < 0) size = measure(uri, resolver)
    } catch (_: Exception) {
      // The other app may answer with anything. Reading the file will show whether it is there.
    }
    return ReceivedFile(uri.toString(), name, size)
  }

  /** Stops at a size that is too large in any case, before a huge file fills the memory. */
  private fun measure(uri: Uri, resolver: ContentResolver): Long =
    resolver.openInputStream(uri)?.use { file ->
      val buffer = ByteArray(65536)
      var size = 0L
      while (size < 100_000_000) {
        val count = file.read(buffer)
        if (count < 0) break
        size += count
      }
      size
    } ?: -1
}
