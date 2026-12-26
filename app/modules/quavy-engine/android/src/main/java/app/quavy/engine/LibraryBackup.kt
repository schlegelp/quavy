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
    // Google keeps 25 MB for an app, and nothing at all if there is more. So stop before that. The rest is for the choice itself and the end of the backup.
    var room = (if (Build.VERSION.SDK_INT >= 26) data.quota else 25_000_000L) - 100_000
    for (file in inOrder(LibraryCopy.filesIn(filesDir))) {
      val size = sizeInBackup(file)
      if (size <= room) {
        fullBackupFile(file, data)
        room -= size
      } else if (file.extension != "jpg") break // Smaller photos may still fit. But details without their score are no use.
    }
  }

  /** What matters most comes first, and of that the newest pieces. A score comes before its details, because the app can make new details from a score. */
  private fun inOrder(files: List<File>): List<File> {
    val read = files.filter { it.name == "score.mxl" }.map { it.parentFile }.toSet()
    fun rank(file: File) =
      when {
        file.parentFile == filesDir -> 0
        file.extension == "jpg" -> if (file.parentFile in read) 4 else 3
        file.name == "original.mxl" -> 2
        else -> 1
      }
    return files.sortedWith(compareBy(::rank).thenByDescending { it.path })
  }

  /** Each file comes with up to three blocks about it, and fills its last block. */
  private fun sizeInBackup(file: File) = file.length() + 4 * 512
}
