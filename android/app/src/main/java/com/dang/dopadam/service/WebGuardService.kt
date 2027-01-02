package com.dang.dopadam.service

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.logic.URL_BAR_IDS
import com.dang.dopadam.logic.hostFromUrlBar
import kotlinx.coroutines.launch
import java.lang.ref.WeakReference

/**
 * Optional second accessibility service: reads the address bar of known browsers, nothing else, and
 * tells [Guard] which site is open. The warning itself is Guard's job.
 */
class WebGuardService : AccessibilityService() {
    private val handler = Handler(Looper.getMainLooper())
    private var lastCheck = 0L
    private var trailingPosted = false

    private val trailing = Runnable {
        trailingPosted = false
        check()
    }

    override fun onServiceConnected() {
        if ((application as DopaDamApp).repository.prefs.byUsage) return disableSelf()
        instance = WeakReference(this)
        // The user may switch this on in the system settings without ever opening the sites screen.
        val app = application as DopaDamApp
        app.appScope.launch { app.repository.applyDefaultSites() }
    }

    /** Pages change many times a second: check now, then at most once more for the events in between. */
    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (trailingPosted) return
        val wait = lastCheck + CHECK_GAP_MS - SystemClock.uptimeMillis()
        if (wait <= 0) {
            check()
        } else {
            trailingPosted = true
            handler.postDelayed(trailing, wait)
        }
    }

    private fun check() {
        lastCheck = SystemClock.uptimeMillis()
        // The tree can go stale under our feet; that must never crash the service.
        runCatching {
            val root = rootInActiveWindow ?: return
            // While the warning is up the active window is ours: nothing to do.
            val pkg = root.packageName?.toString() ?: return
            val ids = URL_BAR_IDS[pkg] ?: return
            // No address bar (scrolled away, full-screen video): keep what was known.
            val node = ids.firstNotNullOfOrNull { root.findAccessibilityNodeInfosByViewId(it).firstOrNull() } ?: return
            // Focused means the user is typing.
            if (node.isFocused) return
            Guard.onPage(pkg, hostFromUrlBar(node.text))
        }
    }

    override fun onInterrupt() = Unit

    override fun onUnbind(intent: Intent?): Boolean {
        disconnect()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        disconnect()
        super.onDestroy()
    }

    private fun disconnect() {
        handler.removeCallbacksAndMessages(null)
        trailingPosted = false
        instance = null
        Guard.onWebGuardGone()
    }

    companion object {
        private const val CHECK_GAP_MS = 250L

        @Volatile
        private var instance: WeakReference<WebGuardService>? = null

        val isRunning: Boolean get() = instance?.get() != null

        /** Main thread only. */
        fun switchOff() {
            instance?.get()?.disableSelf()
        }

        /** Looks at the address bar again, for a page that stays put and so sends no events. */
        fun recheck() {
            val service = instance?.get() ?: return
            service.handler.post { service.check() }
        }
    }
}
