package com.dang.dopadam.service

import android.accessibilityservice.AccessibilityService
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.ViewTreeObserver
import androidx.compose.runtime.mutableStateOf
import com.dang.dopadam.ui.dam.OPENING_MS
import com.dang.dopadam.ui.dam.Opening
import com.dang.dopadam.ui.dam.motionAllowed
import com.dang.dopadam.ui.warning.WarningActions
import com.dang.dopadam.ui.warning.WarningScreen
import com.dang.dopadam.ui.warning.WarningUiState

/** The wall in front of an app. Back, Enter and Esc all mean Thoát. */
class WarningOverlay(private val service: AccessibilityService, private val actions: WarningActions) {
    private val state = mutableStateOf<WarningUiState?>(null)
    private val opening = mutableStateOf<Opening?>(null)
    private val window = ComposeOverlay(service, ComposeOverlay.fullScreen(), ::onKey) { WarningScreen(state.value, actions, opening.value) }

    private fun onKey(event: KeyEvent): Boolean {
        if (event.keyCode !in EXIT_KEYS) return false
        if (event.action == KeyEvent.ACTION_UP && opening.value == null) actions.exit()
        return true
    }

    fun show() {
        logFirstDraw(SystemClock.uptimeMillis())
        window.show()
    }

    /** How long the user looked at the app before the wall covered it, for measuring on real phones. */
    private fun logFirstDraw(startedAt: Long) {
        val frame = window.view
        frame.viewTreeObserver.addOnDrawListener(object : ViewTreeObserver.OnDrawListener {
            private var logged = false

            override fun onDraw() {
                if (logged) return
                logged = true
                Log.i("DopaDam", "warning drawn after ${SystemClock.uptimeMillis() - startedAt} ms")
                // Not allowed to remove the listener while the frame is being drawn.
                frame.post { frame.viewTreeObserver.removeOnDrawListener(this) }
            }
        })
    }

    fun update(newState: WarningUiState) {
        state.value = newState
    }

    fun current(): WarningUiState? = state.value

    /**
     * Takes the wall away. With [how], it opens first: from then on the window passes touches through, and it is
     * gone after [OPENING_MS] whatever happens to this object's owner.
     */
    fun dismiss(how: Opening? = null) {
        if (how == null || !motionAllowed(service)) {
            window.dismiss()
            return
        }
        opening.value = how
        window.params.flags = window.params.flags or ComposeOverlay.PASS_THROUGH
        window.update()
        Handler(Looper.getMainLooper()).postDelayed(window::dismiss, OPENING_MS)
    }

    private companion object {
        val EXIT_KEYS = setOf(KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_ESCAPE)
    }
}
