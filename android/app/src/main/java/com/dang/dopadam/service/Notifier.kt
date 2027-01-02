package com.dang.dopadam.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.dang.dopadam.MainActivity
import com.dang.dopadam.R

object Notifier {
    private const val CHANNEL_GUARD = "guard"
    private const val CHANNEL_ALERTS = "alerts"
    private const val CHANNEL_GATE = "gate"
    const val ID_GUARD = 1
    private const val ID_GATE = 2
    private const val ID_TIMER = 3
    private const val ID_ACCESSIBILITY = 4
    private const val ID_NEW_APP_BASE = 1000

    fun createChannels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_GUARD, context.getString(R.string.channel_guard), NotificationManager.IMPORTANCE_MIN),
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_GATE, context.getString(R.string.channel_gate), NotificationManager.IMPORTANCE_LOW),
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_ALERTS, context.getString(R.string.channel_alerts), NotificationManager.IMPORTANCE_HIGH),
        )
    }

    private fun openApp(context: Context, route: String? = null): PendingIntent {
        val intent = Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .apply { if (route != null) putExtra(MainActivity.EXTRA_ROUTE, route) }
        return PendingIntent.getActivity(
            context,
            route?.hashCode() ?: 0,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }

    private fun canPost(context: Context): Boolean =
        (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            NotificationManagerCompat.from(context).areNotificationsEnabled()

    private fun post(context: Context, id: Int, notification: Notification, tag: String? = null) {
        if (!canPost(context)) return
        try {
            NotificationManagerCompat.from(context).notify(tag, id, notification)
        } catch (e: SecurityException) {
            // Permission revoked between the check and the call; nothing else to do.
        }
    }

    fun guard(context: Context): Notification =
        NotificationCompat.Builder(context, CHANNEL_GUARD)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("DopaDam đang bảo vệ")
            .setContentText("Chạm để mở DopaDam")
            .setContentIntent(openApp(context))
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .build()

    /** While a gate is open: counts down by itself, with a button to close it early. */
    fun gateOpen(context: Context, obj: String, appLabel: String, endsAt: Long) {
        val close = PendingIntent.getBroadcast(
            context, obj.hashCode(), Intent(context, CloseGateReceiver::class.java).putExtra(CloseGateReceiver.EXTRA_OBJECT, obj),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        post(
            context,
            ID_GATE,
            NotificationCompat.Builder(context, CHANNEL_GATE)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(context.getColor(R.color.dd_accent))
                .setContentTitle("Đập đang mở cho $appLabel")
                .setContentText("Hết giờ là đập vỡ và bạn được mời ra.")
                .setWhen(endsAt)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setTimeoutAfter((endsAt - System.currentTimeMillis()).coerceAtLeast(1))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openApp(context))
                .addAction(0, "Đóng đập ngay", close)
                .build(),
            tag = obj,
        )
    }

    fun cancelGate(context: Context, obj: String) = NotificationManagerCompat.from(context).cancel(obj, ID_GATE)

    fun timerRunning(context: Context, activity: String, endsAt: Long) = post(
        context,
        ID_TIMER,
        NotificationCompat.Builder(context, CHANNEL_GUARD)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(activity)
            .setContentText("Đang làm việc khác thay vì vào app giải trí")
            .setWhen(endsAt)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setChronometerCountDown(true)
            .setOngoing(true)
            .build(),
    )

    fun timerDone(context: Context, activity: String, minutes: Int, studyLabel: String?) = post(
        context,
        ID_TIMER,
        NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Xong $minutes phút ${activity.lowercase()}")
            .setContentText(if (studyLabel != null) "Quay lại \"$studyLabel\" nhé." else "Quay lại việc đang làm nhé.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .build(),
    )

    fun newApp(context: Context, pkg: String, label: String) = post(
        context,
        ID_NEW_APP_BASE + (pkg.hashCode() and 0xFFF),
        NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Vừa cài $label")
            .setContentText("Gán tag cho app này để DopaDam biết có cần cảnh báo không.")
            .setContentIntent(openApp(context, MainActivity.ROUTE_APPS))
            .setAutoCancel(true)
            .build(),
    )

    fun accessibilityLost(context: Context) = post(
        context,
        ID_ACCESSIBILITY,
        NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(if (Permissions.byUsage(context)) "DopaDam đã mất quyền canh app" else "DopaDam đã mất quyền Trợ năng")
            .setContentText("Điện thoại đang không được bảo vệ. Chạm để bật lại.")
            .setContentIntent(openApp(context, MainActivity.ROUTE_GUIDE))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .build(),
    )

    /** Accessibility is still switched on, but the system is not running our service (some phones kill it). */
    fun guardNotRunning(context: Context) = post(
        context,
        ID_ACCESSIBILITY,
        NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("DopaDam đã ngừng chạy")
            .setContentText(if (Permissions.byUsage(context)) "Máy đã tắt dịch vụ bảo vệ. Mở DopaDam để chạy lại." else "Trợ năng vẫn bật nhưng dịch vụ bảo vệ không hoạt động. Chạm để xem cách khởi động lại.")
            .setContentIntent(openApp(context, MainActivity.ROUTE_GUIDE))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .build(),
    )

    fun cancelAccessibilityLost(context: Context) = NotificationManagerCompat.from(context).cancel(ID_ACCESSIBILITY)
}
