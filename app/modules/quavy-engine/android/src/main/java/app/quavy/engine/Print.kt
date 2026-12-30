package app.quavy.engine

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException

/** Opens Android's own print window for a page. There the user chooses a printer, or saves a PDF. */
internal object Print {
  /** The page has to stay until the window closes, because Android draws it again for each size of paper. */
  @SuppressLint("StaticFieldLeak")
  private var page: WebView? = null

  /** Only on the main thread. "name" is also the suggested name for a PDF. */
  fun show(activity: Activity, html: String, name: String, promise: Promise) {
    val manager = activity.getSystemService(PrintManager::class.java)
      ?: return promise.reject(CodedException("This phone cannot print."))
    page?.destroy()
    val view = WebView(activity)
    page = view
    // The page has no scripts, and needs nothing from outside.
    view.settings.blockNetworkLoads = true
    view.webViewClient = object : WebViewClient() {
      private var isShown = false

      override fun onPageFinished(view: WebView, url: String?) {
        if (isShown || page !== view) return
        isShown = true
        try {
          // Without a size, Android takes the paper that is usual in the user's country.
          manager.print(name, Document(view, name), PrintAttributes.Builder().build())
          promise.resolve(null)
        } catch (error: Exception) {
          close(view)
          promise.reject(CodedException(error.message ?: "The print window did not open."))
        }
      }
    }
    view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
  }

  private fun close(view: WebView) {
    view.destroy()
    if (page === view) page = null
  }

  /** What the page makes by itself, but it also cleans up at the end. */
  private class Document(private val view: WebView, name: String) : PrintDocumentAdapter() {
    private val pages = view.createPrintDocumentAdapter(name)

    override fun onStart() = pages.onStart()

    override fun onLayout(old: PrintAttributes?, new: PrintAttributes, signal: CancellationSignal?, callback: LayoutResultCallback, extras: Bundle?) =
      pages.onLayout(old, new, signal, callback, extras)

    override fun onWrite(ranges: Array<PageRange>, file: ParcelFileDescriptor, signal: CancellationSignal?, callback: WriteResultCallback) =
      pages.onWrite(ranges, file, signal, callback)

    override fun onFinish() {
      pages.onFinish()
      close(view)
    }
  }
}
