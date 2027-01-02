package com.dang.dopadam.service

import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.content.ContextCompat
import com.dang.dopadam.DopaDamApp

/**
 * The [Guard] without accessibility: several times a second it asks the system which screens were opened (usage
 * access), and it draws over other apps. A moment slower, and blind to websites, but no bank app minds it.
 */
class UsageGuardService : Service(), Hands {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var usage: UsageStatsManager
    private lateinit var power: PowerManager
    private var guard: Guard? = null

    /** The newest event passed on, and the screens that were opened in that very millisecond. */
    private var lastAt = 0L
    private val atLast = HashSet<String>()

    private val poll = object : Runnable {
        override fun run() {
            if (power.isInteractive) look()
            handler.postDelayed(this, if (power.isInteractive) POLL_MS else ASLEEP_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        usage = getSystemService(UsageStatsManager::class.java)
        power = getSystemService(PowerManager::class.java)
        ComposeOverlay.forAccessibility = false
        guard = Guard(this, this).also { it.start() }
        // What is in front already was opened some time ago.
        val now = System.currentTimeMillis()
        opened(now - LOOK_BACK_MS, now).lastOrNull()?.let { (pkg, name, at) ->
            lastAt = at
            atLast += name
            guard?.onWindow(pkg, name)
        }
        handler.post(poll)
        running = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Owed to the system after every start.
        guard?.startGuardForeground()
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        running = false
        handler.removeCallbacksAndMessages(null)
        guard?.stop()
        guard = null
        super.onDestroy()
    }

    /** Package, class and time of the screens that came to the front, oldest first. */
    private fun opened(from: Long, to: Long): List<Triple<String, String, Long>> = buildList {
        // Null or refused while the phone is locked after a start, or once the permission is gone.
        val events = runCatching { usage.queryEvents(from, to) }.getOrNull() ?: return@buildList
        val event = UsageEvents.Event()
        while (events.getNextEvent(event)) {
            // ACTIVITY_RESUMED, under its name from before Android 10.
            @Suppress("DEPRECATION")
            if (event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND) add(Triple(event.packageName, event.className.orEmpty(), event.timeStamp))
        }
    }

    private fun look() {
        val now = System.currentTimeMillis()
        // After the clock was set back the last event lies in the future.
        if (lastAt > now) lastAt = now
        val new = opened(if (lastAt == 0L) now - POLL_MS else lastAt, now + 1000).filter { (_, name, at) -> at > lastAt || at == lastAt && name !in atLast }
        for ((i, event) in new.withIndex()) {
            val (pkg, name, at) = event
            if (at > lastAt) atLast.clear()
            lastAt = at
            atLast += name
            // Left again before anyone looked: nothing to ask about.
            if (guard?.isGuarded(pkg) == true && new.drop(i + 1).any { it.first != pkg }) continue
            guard?.onWindow(pkg, name)
        }
    }

    override fun home() {
        runCatching { startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    override fun back(): Boolean = false

    override fun mayDraw(): Boolean = Permissions.overlayAllowed(this)

    companion object {
        private const val POLL_MS = 250L
        private const val ASLEEP_MS = 1000L
        private const val LOOK_BACK_MS = 10 * 60_000L
        private var running = false

        /** Changes the way of watching. Main thread only. */
        fun choose(context: Context, byUsage: Boolean) {
            (context.applicationContext as DopaDamApp).repository.prefs.byUsage = byUsage
            if (byUsage) {
                GuardService.switchOff()
                WebGuardService.switchOff()
            }
            sync(context)
        }

        /** Runs it if it was chosen and may, stops it if not. The system refuses a start from the background now and then. */
        fun sync(context: Context) {
            val intent = Intent(context, UsageGuardService::class.java)
            val prefs = (context.applicationContext as DopaDamApp).repository.prefs
            if (!prefs.byUsage) {
                context.stopService(intent)
            } else if (!running && Permissions.usageAllowed(context) && Permissions.overlayAllowed(context)) {
                runCatching { ContextCompat.startForegroundService(context, intent) }
            }
        }
    }
}

/** Unlike an accessibility service this one is not started by the system. */
class StartReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) UsageGuardService.sync(context)
    }
}
