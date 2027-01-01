package com.dang.dopadam.service

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import java.lang.ref.WeakReference

/**
 * An empty screen of DopaDam between the wall and the app behind it. The wall alone is a window over an app that still
 * thinks it is in front: its film plays on, and on the way home it shrinks into a floating window. With this screen in
 * between the app has really been left. Taken away, the phone shows the app again exactly as it was.
 */
class CoverActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())

    /** Nothing may leave the user on an empty screen. */
    private val leaveIfBare = object : Runnable {
        override fun run() {
            if (GuardService.wallIsUp) handler.postDelayed(this, BARE_MS) else vanish()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        shown = WeakReference(this)
        if (!wanted) finishAndRemoveTask()
    }

    override fun onResume() {
        super.onResume()
        isUp = true
        handler.removeCallbacks(leaveIfBare)
        handler.postDelayed(leaveIfBare, BARE_MS)
        val next = whenUp
        whenUp = null
        next?.invoke()
    }

    /** Something else is in front (the home screen, or nothing with the screen off): its work is done. */
    override fun onStop() {
        super.onStop()
        // A new one may already have taken its place.
        if (shown?.get() === this) isUp = false
        handler.removeCallbacksAndMessages(null)
        finishAndRemoveTask()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        if (shown?.get() === this) {
            shown = null
            isUp = false
        }
        super.onDestroy()
    }

    /** At once: the system's own slide would show this empty screen next to the app. */
    private fun vanish() {
        finishAndRemoveTask()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0)
        } else {
            @Suppress("DEPRECATION")
            overridePendingTransition(0, 0)
        }
    }

    /** Main thread only. */
    companion object {
        private const val BARE_MS = 2500L
        private var shown: WeakReference<CoverActivity>? = null
        private var wanted = false
        private var whenUp: (() -> Unit)? = null

        /** In front right now. Some phones refuse to open a screen from the background; then it never is. */
        var isUp = false
            private set

        /** Without [Intent.FLAG_ACTIVITY_NO_USER_ACTION] the app below would take it for the user leaving and float. */
        const val QUIETLY = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION or Intent.FLAG_ACTIVITY_NO_ANIMATION

        fun show(context: Context, then: (() -> Unit)? = null) {
            wanted = true
            whenUp = then
            runCatching { context.startActivity(Intent(context, CoverActivity::class.java).addFlags(QUIETLY)) }
        }

        /** Back to the app below. */
        fun hide() {
            wanted = false
            whenUp = null
            isUp = false
            shown?.get()?.vanish()
        }
    }
}
