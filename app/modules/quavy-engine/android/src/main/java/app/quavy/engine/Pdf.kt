package app.quavy.engine

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.IOException
import kotlin.math.max
import kotlin.math.roundToInt

class PdfFile(
  @Field val uri: String = "",
  @Field val pages: Int = 0
) : Record

/** The longer side of a page, in pixels. The engine scales pages to a width of 1920. */
private const val LONGEST = 3000

/** Turns the pages of a PDF into pictures, which are then read like photos. */
internal object Pdf {
  /** The user may have picked a file that is still in the cloud, but Android can only draw pages of one that is on the phone. */
  fun open(uri: Uri, context: Context): PdfFile {
    val folder = folder(context)
    val copy = File.createTempFile("pdf", ".pdf", folder)
    try {
      val file = context.contentResolver.openInputStream(uri) ?: throw CodedException("This file cannot be opened.")
      file.use { from -> copy.outputStream().use { from.copyTo(it) } }
      return PdfFile(Uri.fromFile(copy).toString(), use(copy) { it.pageCount })
    } catch (error: Exception) {
      copy.delete()
      throw error
    }
  }

  /** Counts from 1. */
  fun draw(pdf: File, number: Int, context: Context): String = use(pdf) { document ->
    document.openPage(number - 1).use { page ->
      val scale = LONGEST.toDouble() / max(page.width, page.height)
      val picture = Bitmap.createBitmap(max(1, (page.width * scale).roundToInt()), max(1, (page.height * scale).roundToInt()), Bitmap.Config.ARGB_8888)
      try {
        // The paper itself is not part of a PDF.
        picture.eraseColor(Color.WHITE)
        page.render(picture, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)
        val drawn = File.createTempFile("page", ".jpg", folder(context))
        val isWhole = drawn.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, 95, it) }
        if (!isWhole) throw CodedException("There is not enough space on this phone.")
        Uri.fromFile(drawn).toString()
      } finally {
        picture.recycle()
      }
    }
  }

  /** storage.ts empties it. */
  private fun folder(context: Context) = File(context.cacheDir, "Pdf").apply { mkdirs() }

  /** Android allows only one open PDF at a time. */
  @Synchronized
  private fun <T> use(pdf: File, action: (PdfRenderer) -> T): T {
    val file = ParcelFileDescriptor.open(pdf, ParcelFileDescriptor.MODE_READ_ONLY)
    val document = try {
      PdfRenderer(file)
    } catch (error: Exception) {
      file.close()
      throw when (error) {
        is SecurityException -> CodedException("This PDF is protected with a password.")
        is IOException -> CodedException("This is not a PDF, or it is damaged.")
        else -> error
      }
    }
    return document.use(action)
  }
}
