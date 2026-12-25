package app.clefcatch.engine

import android.app.Activity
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
    // Only what other apps offer, never the app's own files.
    val uris = addressesIn(intent).filter { it.scheme == ContentResolver.SCHEME_CONTENT && !isOwn(it) }
    for (uri in uris) {
      try {
        // The permission to read the file would end with this screen, so extend it until the phone restarts.
        // Sent along with the start of the app, it would be asked for again, and refused, when the app is opened from the list of recent apps.
        grantUriPermission(packageName, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
      } catch (_: SecurityException) {
        // There is none. The app will find out when it reads the file, and tell the user.
      }
    }
    startActivity(packageManager.getLaunchIntentForPackage(packageName)!!)
    ReceivedFiles.add(uris)
    finish()
  }

  /** The part before "@" is the number of a user of the phone. */
  private fun isOwn(uri: Uri) =
    packageManager.resolveContentProvider(uri.authority.orEmpty().substringAfterLast('@'), 0)?.packageName == packageName

  private fun addressesIn(intent: Intent): List<Uri> = when (intent.action) {
    Intent.ACTION_VIEW -> listOfNotNull(intent.data)
    Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
    Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
    else -> emptyList()
  }
}
