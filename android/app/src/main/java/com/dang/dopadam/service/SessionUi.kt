package com.dang.dopadam.service

import android.accessibilityservice.AccessibilityService
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.WindowManager
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import com.dang.dopadam.data.Prefs
import com.dang.dopadam.logic.milestoneLine
import com.dang.dopadam.logic.milestonesFor
import com.dang.dopadam.ui.dam.BANNER_MS
import com.dang.dopadam.ui.dam.BURST_MS
import com.dang.dopadam.ui.dam.BannerText
import com.dang.dopadam.ui.dam.Burst
import com.dang.dopadam.ui.dam.FINAL_SECONDS
import com.dang.dopadam.ui.dam.FinalCountdown
import com.dang.dopadam.ui.dam.MilestoneBanner
import com.dang.dopadam.ui.dam.TimerPill

/** The floating parts of an open gate. GuardService says what is in front and how long is left; this only shows it. */
class SessionUi(private val service: AccessibilityService, private val prefs: Prefs, private val onClose: () -> Unit) {
    private val handler = Handler(Looper.getMainLooper())
    private val remaining = mutableLongStateOf(0)
    private val total = mutableLongStateOf(1)
    private val seconds = mutableIntStateOf(FINAL_SECONDS)
    private var pill: ComposeOverlay? = null
    private var banner: ComposeOverlay? = null
    private var final: ComposeOverlay? = null

    /** The object whose gate is open in front of the user right now. */
    var obj: String? = null
        private set
    private var announced = mutableSetOf<Int>()

    fun show(target: String, remainingMs: Long, totalMs: Long) {
        if (target != obj) {
            hide()
            obj = target
            // Milestones already behind us (the app was reopened) are not announced late.
            announced = milestonesFor(((totalMs + 59_999) / 60_000).toInt()).filter { remainingMs < it * 60_000L - LATE_MS }.toMutableSet()
        }
        remaining.longValue = remainingMs
        total.longValue = totalMs
        val left = ((remainingMs + 999) / 1000).toInt()
        // The last seconds have their own big number.
        if (!prefs.timerPill || left <= FINAL_SECONDS) hidePill() else if (pill == null) showPill()
        if (prefs.milestones) {
            val due = milestonesFor(((totalMs + 59_999) / 60_000).toInt()).firstOrNull { it !in announced && remainingMs <= it * 60_000L }
            if (due != null) {
                announced += due
                showBanner(due, remainingMs, totalMs)
            }
        }
        if (left in 1..FINAL_SECONDS) {
            seconds.intValue = left
            if (final == null) {
                hidePill()
                hideBanner()
                final = ComposeOverlay(service, ComposeOverlay.fullScreen(ComposeOverlay.PASS_THROUGH)) { FinalCountdown(seconds.intValue) }.also { it.show() }
            }
        } else if (final != null) {
            final?.dismiss()
            final = null
        }
    }

    fun hide() {
        obj = null
        hidePill()
        hideBanner()
        final?.dismiss()
        final = null
    }

    private fun showPill() {
        val metrics = service.resources.displayMetrics
        val params = ComposeOverlay.small(ComposeOverlay.TOUCH_ONLY).apply {
            gravity = Gravity.TOP or Gravity.START
            x = (prefs.pillX * metrics.widthPixels).toInt()
            y = (prefs.pillY * metrics.heightPixels).toInt()
        }
        lateinit var window: ComposeOverlay
        fun keepInside() {
            val x = params.x.coerceIn(0, (metrics.widthPixels - window.view.width).coerceAtLeast(0))
            val y = params.y.coerceIn(0, (metrics.heightPixels - window.view.height).coerceAtLeast(0))
            params.x = x
            params.y = y
            window.update()
        }
        window = ComposeOverlay(service, params) {
            TimerPill(
                remaining.longValue, total.longValue,
                onDrag = { dx, dy ->
                    params.x += dx.toInt()
                    params.y += dy.toInt()
                    keepInside()
                },
                onDrop = {
                    prefs.pillX = params.x.toFloat() / metrics.widthPixels
                    prefs.pillY = params.y.toFloat() / metrics.heightPixels
                },
                onClose = onClose,
            )
        }
        window.show()
        // Opened by a tap it is wider: "Đóng đập" must not end up outside the screen.
        window.view.addOnLayoutChangeListener { view, left, _, right, _, oldLeft, _, oldRight, _ ->
            if (right - left != oldRight - oldLeft) view.post { keepInside() }
        }
        pill = window
    }

    private fun hidePill() {
        pill?.dismiss()
        pill = null
    }

    private fun showBanner(minutes: Int, remainingMs: Long, totalMs: Long) {
        hideBanner()
        val text = BannerText("Còn $minutes phút", milestoneLine(minutes, totalMs.toInt() / 1000 + minutes), remainingMs.toFloat() / totalMs)
        val params = ComposeOverlay.small(ComposeOverlay.PASS_THROUGH).apply {
            width = WindowManager.LayoutParams.MATCH_PARENT
            gravity = Gravity.TOP
        }
        val window = ComposeOverlay(service, params) { MilestoneBanner(text) }
        window.show()
        banner = window
        handler.postDelayed({ if (banner === window) hideBanner() }, BANNER_MS)
    }

    private fun hideBanner() {
        banner?.dismiss()
        banner = null
    }

    /** Covers the screen while the app below is left. Removes itself. */
    fun burst(title: String) {
        val window = ComposeOverlay(service, ComposeOverlay.fullScreen()) { Burst(title) }
        window.show()
        handler.postDelayed(window::dismiss, BURST_MS)
    }

    private companion object {
        const val LATE_MS = 5000L
    }
}
