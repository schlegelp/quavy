package app.quavy.engine

import android.app.backup.BackupAgentHelper
import android.app.backup.FullBackupDataOutput
import android.os.Build
import java.io.File

/**
 * What Android's own backup takes, and what moves along when a new phone is set up from this one.
 * Android calls this while the app is closed, and puts the files back by itself when the app is installed again.
 */
class LibraryBackup : BackupAgentHelper() {
  override fun onFullBackup(data: FullBackupDataOutput) {
    // Written by backup.ts. As long as the user has not chosen anything, nothing goes out.
    val choice = File(filesDir, "backup")
    if (!choice.exists()) return
    // Also if it says "off", because this replaces an earlier backup.
    fullBackupFile(choice, data)
    if (choice.readText() != "on") return
    val files = LibraryCopy.filesIn(filesDir)
    // Google keeps 25 MB for an app, and nothing at all if there is more. Then the scores matter most.
    val room = if (Build.VERSION.SDK_INT >= 26) data.quota else 25_000_000L
    // The rest is for the choice itself and the end of the backup.
    val fits = files.sumOf(::sizeInBackup) + 100_000 <= room
    for (file in files) if (fits || file.extension != "jpg") fullBackupFile(file, data)
  }

  /** Each file comes with up to three blocks about it, and fills its last block. */
  private fun sizeInBackup(file: File) = file.length() + 4 * 512
}
