package app.clefcatch.engine

import android.app.Activity
import android.content.ClipData
import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.core.content.IntentCompat

/**
 * Other apps hand their files to this invisible screen, which passes them on and closes.
 * The app's main screen should not get them directly: Android remembers what that was first
 * opened with, and repeats it whenever it brings back an app that it had closed.
 */
class ReceivingActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // Only what other apps offer, never an address inside the app's own folder.
    val uris = addressesIn(intent).filter { it.scheme == ContentResolver.SCHEME_CONTENT }
    val app = packageManager.getLaunchIntentForPackage(packageName)!!
    if (uris.isNotEmpty()) {
      // The permission to read the files would end with this screen.
      app.clipData = ClipData.newRawUri(null, uris[0]).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
      app.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    try {
      startActivity(app)
    } catch (_: SecurityException) {
      // There was no permission. The app will find that out when it reads the files, and tell the user.
      app.clipData = null
      startActivity(app)
    }
    ReceivedFiles.add(uris)
    finish()
  }

  private fun addressesIn(intent: Intent): List<Uri> = when (intent.action) {
    Intent.ACTION_VIEW -> listOfNotNull(intent.data)
    Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
    Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
    else -> emptyList()
  }
}
