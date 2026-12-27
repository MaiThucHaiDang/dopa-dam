package com.dang.dopadam.service

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

private const val REQUEST_CODE = 1
private const val EXTRA_ACTIVITY = "activity"
private const val EXTRA_MINUTES = "minutes"
private const val EXTRA_STUDY_LABEL = "studyLabel"

/**
 * The "Làm việc khác" reminder. It is an alarm, not a Handler delay: the phone usually sleeps while the
 * user is away doing something else, and the alarm also survives the process being killed.
 */
object ActivityTimer {
    fun schedule(context: Context, activity: String, minutes: Int, studyLabel: String?, endsAt: Long) {
        val alarms = context.getSystemService(AlarmManager::class.java) ?: return
        val intent = Intent(context, ActivityTimerReceiver::class.java)
            .putExtra(EXTRA_ACTIVITY, activity)
            .putExtra(EXTRA_MINUTES, minutes)
            .putExtra(EXTRA_STUDY_LABEL, studyLabel)
        // One request code for every timer: a new one replaces the old one.
        val pending = PendingIntent.getBroadcast(
            context,
            REQUEST_CODE,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            try {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endsAt, pending)
                return
            } catch (e: SecurityException) {
                // Exact alarms were refused after all; a slightly late reminder is still useful.
            }
        }
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endsAt, pending)
    }
}

class ActivityTimerReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val activity = intent.getStringExtra(EXTRA_ACTIVITY) ?: return
        Notifier.timerDone(
            context,
            activity,
            intent.getIntExtra(EXTRA_MINUTES, 0),
            intent.getStringExtra(EXTRA_STUDY_LABEL),
        )
    }
}

/** "Đóng đập ngay" on the notification of an open gate. */
class CloseGateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = GuardService.closeOpenGate(intent.getStringExtra(EXTRA_OBJECT))

    companion object {
        const val EXTRA_OBJECT = "object"
    }
}
