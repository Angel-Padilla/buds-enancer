package com.kerans.systemeq

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log

/**
 * Keeps the process alive while the equalizer is on, and restores the saved
 * curve if the system restarts the process.
 */
class SystemEqService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      showNotification()
      if (!SystemEqEngine.isActive) {
        val curve = SystemEqEngine.saved(this)
        if (curve == null) {
          stopSelf()
          return START_NOT_STICKY
        }
        SystemEqEngine.apply(curve)
      }
    } catch (failure: RuntimeException) {
      Log.w("SystemEq", "Could not restore the equalizer", failure)
      SystemEqEngine.release()
      stopSelf()
      return START_NOT_STICKY
    }
    return START_STICKY
  }

  override fun onDestroy() {
    SystemEqEngine.release()
    super.onDestroy()
  }

  private fun showNotification() {
    val manager = getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL, "Earbud correction", NotificationManager.IMPORTANCE_LOW),
    )
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
    }
    val notification = Notification.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_headset)
      .setContentTitle("Earbud correction is on")
      .setContentText("Applied to all audio on this phone.")
      .setContentIntent(open)
      .setOngoing(true)
      .build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private companion object {
    const val CHANNEL = "system-eq"
    const val NOTIFICATION_ID = 1
  }
}
