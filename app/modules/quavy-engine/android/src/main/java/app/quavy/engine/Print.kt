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
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException

/** Opens Android's own print window for a page. There the user chooses a printer, or saves a PDF. Everything here runs on the main thread. */
internal object Print {
  /** The page has to stay until the window closes, because Android draws it again for each size of paper. */
  @SuppressLint("StaticFieldLeak")
  private var page: WebView? = null

  /** While the page loads. True once the window has opened, or false if this was cancelled. */
  private var waiting: Promise? = null

  /** "name" is also the suggested name for a PDF. */
  fun show(activity: Activity, html: String, name: String, promise: Promise) {
    val manager = activity.getSystemService(PrintManager::class.java)
      ?: return promise.reject(CodedException("This phone cannot print."))
    cancel()
    val view = WebView(activity)
    page = view
    waiting = promise
    // The page has no scripts, and needs nothing from outside.
    view.settings.blockNetworkLoads = true
    // Otherwise a larger text size on the phone would also count on paper.
    view.settings.textZoom = 100
    view.webViewClient = object : WebViewClient() {
      override fun onPageFinished(view: WebView, url: String?) {
        if (page !== view || waiting == null) return
        try {
          // Without a size, Android takes the paper that is usual in the user's country.
          manager.print(name, Document(view, name), PrintAttributes.Builder().build())
            ?: throw IllegalStateException("The print window did not open.")
          answer { it.resolve(true) }
        } catch (error: Exception) {
          fail(view, error.message ?: "The print window did not open.")
        }
      }

      /** Otherwise Android would close the whole app. */
      override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        fail(view, "This piece needs more memory than the phone has.")
        return true
      }
    }
    view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
  }

  /** Only while the page still loads. An open window belongs to the user. */
  fun cancel() {
    if (waiting == null) return
    page?.let { close(it) }
    answer { it.resolve(false) }
  }

  private fun answer(how: (Promise) -> Unit) {
    val promise = waiting ?: return
    waiting = null
    how(promise)
  }

  private fun fail(view: WebView, problem: String) {
    val isCurrent = page === view
    close(view)
    if (isCurrent) answer { it.reject(CodedException(problem)) }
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
