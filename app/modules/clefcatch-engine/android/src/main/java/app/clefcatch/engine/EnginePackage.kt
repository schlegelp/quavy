package app.clefcatch.engine

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/** Notices when the app is opened with a file. Expo finds this class by its name. */
class EnginePackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) = application.registerActivityLifecycleCallbacks(Restoring)
    })

  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(object : ReactActivityLifecycleListener {
      override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
        val intent = activity.intent ?: return
        val isFromHistory = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        ReceivedFiles.take(intent, isRepeated = Restoring.isRestored || isFromHistory)
      }

      override fun onNewIntent(intent: Intent?): Boolean {
        if (intent != null) ReceivedFiles.take(intent, isRepeated = false)
        return false
      }
    })
}

/**
 * When Android brings back an app that it had closed, it repeats what the app was first opened with.
 * Only the saved state tells the difference, and Expo's activity hides that from the listener above.
 * Before Android 10 there is no way to see it, so the app asks about the same file again.
 */
private object Restoring : Application.ActivityLifecycleCallbacks {
  var isRestored = false
    private set

  override fun onActivityPreCreated(activity: Activity, savedInstanceState: Bundle?) {
    isRestored = savedInstanceState != null
  }

  override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
  override fun onActivityStarted(activity: Activity) {}
  override fun onActivityResumed(activity: Activity) {}
  override fun onActivityPaused(activity: Activity) {}
  override fun onActivityStopped(activity: Activity) {}
  override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
  override fun onActivityDestroyed(activity: Activity) {}
}
