package app.quavy.engine

import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import org.json.JSONObject

/** The whole library as one zip file, to keep it somewhere else or to move it to another phone. */
internal object LibraryCopy {
  /** Comes first in the file and tells how many others follow. */
  private const val MARK = "quavy-library.json"

  /** Nothing else goes in or comes out, so a file from elsewhere cannot write to other places. */
  private val known =
    Regex("""library/[A-Za-z0-9_-]{1,64}/(details\.json|(score|original)\.mxl|photo-[0-9]{1,3}\.jpg)|collections\.json|look|repeats|share-reminder-seen|examples-added""")
  private const val LARGEST_FILE = 200_000_000L
  private const val SPARE = 200_000_000L

  fun filesIn(root: File) = root.walk().filter { it.isFile && known.matches(it.relativeTo(root).path) }.toList()

  fun write(root: File, to: OutputStream) {
    // The app may finish reading a scan meanwhile. With the details from before, it is just read again from the copy. With later ones, its score would be missing.
    // Twice, for a scan that is being added just now.
    val details = HashMap<File, ByteArray>()
    var files = emptyList<File>()
    repeat(2) {
      files = filesIn(root)
      for (file in files) if (file.name == "details.json") details.getOrPut(file) { file.readBytes() }
    }
    ZipOutputStream(to.buffered()).use { zip ->
      zip.putNextEntry(ZipEntry(MARK))
      zip.write(JSONObject().put("version", 1).put("files", files.size).toString().toByteArray())
      zip.closeEntry()
      for (file in files) {
        // Photos and scores are compressed already.
        zip.setLevel(if (file.extension == "jpg" || file.extension == "mxl") Deflater.NO_COMPRESSION else Deflater.DEFAULT_COMPRESSION)
        zip.putNextEntry(ZipEntry(file.relativeTo(root).path))
        (details[file]?.inputStream() ?: file.inputStream()).use { it.copyTo(zip) }
        zip.closeEntry()
      }
    }
  }

  /** Unpacks a copy into an empty folder. Leaves nothing behind if something is wrong with it. */
  fun unpack(from: InputStream, target: File) {
    target.deleteRecursively()
    target.mkdirs()
    try {
      ZipInputStream(from.buffered()).use { zip ->
        val first = zip.nextEntry
        if (first?.name != MARK) throw CodedException("This is not a copy of a Quavy library.")
        val mark = JSONObject(String(readAtMost(zip, 1000)))
        if (mark.optInt("version") != 1) throw CodedException("This copy comes from a newer version of Quavy.")
        val expected = mark.optInt("files", -1)
        var room = target.usableSpace - SPARE
        var count = 0
        while (true) {
          val entry = zip.nextEntry ?: break
          if (!known.matches(entry.name) || count >= expected) throw CodedException("There are unknown files in this copy.")
          val file = File(target, entry.name)
          file.parentFile?.mkdirs()
          room -= file.outputStream().use { copyAtMost(zip, it, minOf(LARGEST_FILE, room)) }
          count++
        }
        if (count != expected) throw CodedException("This copy is not complete.")
      }
    } catch (error: Exception) {
      target.deleteRecursively()
      throw if (error is IOException || error is org.json.JSONException) CodedException("This copy is damaged or not complete.") else error
    }
  }

  private fun readAtMost(from: InputStream, most: Long) = java.io.ByteArrayOutputStream().also { copyAtMost(from, it, most) }.toByteArray()

  private fun copyAtMost(from: InputStream, to: OutputStream, most: Long): Long {
    val buffer = ByteArray(65536)
    var size = 0L
    while (true) {
      val count = from.read(buffer)
      if (count < 0) return size
      size += count
      if (size > most) throw CodedException(if (most < LARGEST_FILE) "There is not enough space on this phone." else "A file in this copy is too large.")
      to.write(buffer, 0, count)
    }
  }
}
