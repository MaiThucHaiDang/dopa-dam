package com.dang.dopadam

import android.app.Application
import android.provider.Settings
import com.dang.dopadam.data.AppDatabase
import com.dang.dopadam.data.Prefs
import com.dang.dopadam.data.Repository
import com.dang.dopadam.service.Notifier
import com.dang.dopadam.service.PermissionWatchWorker
import com.dang.dopadam.sync.SyncManager
import com.dang.dopadam.sync.SyncWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class DopaDamApp : Application() {
    lateinit var repository: Repository
        private set
    lateinit var sync: SyncManager
        private set

    /** Work that outlives a screen (sync); cancelled only with the process. */
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    override fun onCreate() {
        super.onCreate()
        repository = Repository(AppDatabase.open(this), Prefs(this))
        sync = SyncManager(this, repository)
        // adb shell settings put global dopadam_visit_minute_ms 24000
        if (BuildConfig.DEBUG) repository.visitMinuteMs = Settings.Global.getLong(contentResolver, "dopadam_visit_minute_ms", 60_000L)
        Notifier.createChannels(this)
        PermissionWatchWorker.schedule(this)
        SyncWorker.schedule(this)
        appScope.launch {
            sync.restore()
            sync.refreshConfigOnStart()
            sync.maybeSync(minIntervalMs = 0)
        }
    }
}
