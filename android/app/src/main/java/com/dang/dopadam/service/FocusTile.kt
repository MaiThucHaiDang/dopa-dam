package com.dang.dopadam.service

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.MainActivity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Quick Settings: one touch starts 25 minutes of focus; while it runs the tile opens the focus page. */
class FocusTile : TileService() {
    private val app get() = application as DopaDamApp

    override fun onStartListening() = refresh()

    override fun onClick() {
        app.appScope.launch {
            val now = System.currentTimeMillis()
            if (app.repository.studyStatus(now).active) {
                withContext(Dispatchers.Main) { open() }
            } else {
                app.repository.startStudy(MINUTES, null, now)
                app.sync.maybeSync(minIntervalMs = 0)
                refresh()
            }
        }
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    private fun open() {
        val intent = Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(MainActivity.EXTRA_ROUTE, MainActivity.ROUTE_STUDY)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 4, intent, PendingIntent.FLAG_IMMUTABLE))
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }

    private fun refresh() {
        app.appScope.launch {
            val active = app.repository.studyStatus(System.currentTimeMillis()).active
            withContext(Dispatchers.Main) {
                qsTile?.run {
                    state = if (active) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) subtitle = if (active) "Đang chạy" else "25 phút"
                    updateTile()
                }
            }
        }
    }

    private companion object {
        const val MINUTES = 25
    }
}
