package com.dang.dopadam.service

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.compose.ui.graphics.asAndroidBitmap
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.MainActivity
import com.dang.dopadam.R
import com.dang.dopadam.ui.dam.paintDam
import kotlinx.coroutines.launch

/** The dam on the home screen: today's water level and the days in a row. */
class DamWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val pending = goAsync()
        val app = context.applicationContext as DopaDamApp
        app.appScope.launch {
            try {
                draw(app, manager, ids)
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        /** Cheap when no widget is placed. */
        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context) ?: return
            val ids = manager.getAppWidgetIds(ComponentName(context, DamWidget::class.java))
            if (ids.isEmpty()) return
            val app = context.applicationContext as DopaDamApp
            app.appScope.launch { draw(app, manager, ids) }
        }

        private suspend fun draw(app: DopaDamApp, manager: AppWidgetManager, ids: IntArray) {
            val dam = app.repository.damState(System.currentTimeMillis())
            val scene = paintDam(760, 400, app.resources.displayMetrics.density * 0.76f, dam.level.toFloat(), dam.energyToday).asAndroidBitmap()
            val views = RemoteViews(app.packageName, R.layout.dam_widget).apply {
                setImageViewBitmap(R.id.widget_scene, scene)
                setTextViewText(R.id.widget_minutes, if (dam.budgetMinutes > 0) "${dam.usedMinutes.toInt()} / ${dam.budgetMinutes} phút" else "${dam.usedMinutes.toInt()} phút")
                setTextViewText(R.id.widget_line, "${dam.energyToday} kWh · giữ đập ${dam.streak} ngày")
                setOnClickPendingIntent(
                    R.id.widget_root,
                    PendingIntent.getActivity(app, 3, Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE),
                )
            }
            for (id in ids) manager.updateAppWidget(id, views)
        }
    }
}
