package app.quavy.engine

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Tells Android, and with a notification the user, that the app is still at
 * work, so that it isn't paused in the background. The work itself is done by
 * the module.
 */
class ReadingService : Service() {
  private lateinit var wakeLock: PowerManager.WakeLock
  private var lastStart = 0

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    wakeLock = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "quavy:reading")
    wakeLock.setReferenceCounted(false)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    lastStart = startId
    try {
      ServiceCompat.startForeground(this, ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } catch (_: IllegalStateException) {
      // The user has just left the app, or Android's daily limit is used up.
      stopSelf(startId)
      return START_NOT_STICKY
    }
    if (isWanted) {
      running = this
      stayAwake()
    } else {
      // Android crashes the app if a service is stopped before it has shown its notification, so stop() leaves it to us.
      stopSelf(startId)
    }
    return START_NOT_STICKY
  }

  /** Newer versions of Android allow this only for some hours a day. Reading then goes on while the app is open. */
  override fun onTimeout(startId: Int, fgsType: Int) = end()

  /**
   * From here on show() must do nothing, or its notification would stay for ever. With the number of the last
   * start, Android ignores this if another start is on its way. That one then finds out by itself that it isn't wanted.
   */
  private fun end() {
    running = null
    stopSelf(lastStart)
  }

  override fun onDestroy() {
    running = null
    wakeLock.release()
    super.onDestroy()
  }

  /** Ends by itself if nothing is heard from the engine for a long time. */
  private fun stayAwake() = wakeLock.acquire(10 * 60 * 1000L)

  private fun notification(): Notification {
    val channel = NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW).setName("Reading sheet music").build()
    NotificationManagerCompat.from(this).createNotificationChannel(channel)
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val percent = (share * 100).toInt()
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.quavy_reading)
      .setContentTitle("Reading the music… $percent%")
      .setContentText(title)
      .setProgress(100, percent, false)
      .setContentIntent(open)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .build()
  }

  companion object {
    private const val ID = 1
    private const val CHANNEL = "reading"

    /** Services live on the main thread, so everything here happens there, one after the other. */
    private val main = Handler(Looper.getMainLooper())
    private var running: ReadingService? = null
    private var isWanted = false
    private var title = ""
    private var share = 0.0

    fun start(context: Context) {
      main.post {
        isWanted = true
        try {
          ContextCompat.startForegroundService(context, Intent(context, ReadingService::class.java))
        } catch (_: IllegalStateException) {
          // Only possible while the app is on the screen. Reading works without it, but may pause later.
        }
      }
    }

    fun stop() {
      main.post {
        isWanted = false
        running?.end()
      }
    }

    fun show(newTitle: String, newShare: Double) {
      main.post {
        title = newTitle
        share = newShare
        running?.run {
          stayAwake()
          getSystemService(NotificationManager::class.java).notify(ID, notification())
        }
      }
    }
  }
}
