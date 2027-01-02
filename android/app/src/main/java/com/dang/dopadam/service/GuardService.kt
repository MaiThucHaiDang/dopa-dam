package com.dang.dopadam.service

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import com.dang.dopadam.DopaDamApp
import java.lang.ref.WeakReference

/** The [Guard] as an accessibility service: told at once of every window (window-state events only, never content). */
class GuardService : AccessibilityService(), Hands {
    private var guard: Guard? = null

    override fun onServiceConnected() {
        // The user chose the way without accessibility: two guards would put up two walls.
        if ((application as DopaDamApp).repository.prefs.byUsage) return disableSelf()
        instance = WeakReference(this)
        ComposeOverlay.forAccessibility = true
        guard = Guard(this, this).also { it.start() }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val gone = event.contentChangeTypes and AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_DISAPPEARED != 0
        guard?.onWindow(event.packageName?.toString() ?: return, event.className?.toString(), gone)
    }

    override fun home() {
        performGlobalAction(GLOBAL_ACTION_HOME)
    }

    override fun back(): Boolean = performGlobalAction(GLOBAL_ACTION_BACK)

    override fun mayDraw(): Boolean = true

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        guard?.stop()
        guard = null
        instance = null
        super.onDestroy()
    }

    companion object {
        private var instance: WeakReference<GuardService>? = null

        /** Takes DopaDam out of the phone's list of running accessibility services. Main thread only. */
        fun switchOff() {
            instance?.get()?.disableSelf()
        }
    }
}
