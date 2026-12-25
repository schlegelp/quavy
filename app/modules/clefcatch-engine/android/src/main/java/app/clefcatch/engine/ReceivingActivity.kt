package app.clefcatch.engine

import android.app.Activity
import android.content.ClipData
import android.content.ContentResolver
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Process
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
    val app = packageManager.getLaunchIntentForPackage(packageName)!!
    // The permission to read the files would end with this screen. Passing on one without permission would fail for all.
    val readable = uris.filter {
      checkUriPermission(it, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED
    }
    if (readable.isNotEmpty()) {
      app.clipData = ClipData.newRawUri(null, readable[0]).apply { readable.drop(1).forEach { addItem(ClipData.Item(it)) } }
      app.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    try {
      startActivity(app)
    } catch (_: SecurityException) {
      // The app will find out when it reads the files, and tell the user.
      app.clipData = null
      startActivity(app)
    }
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
