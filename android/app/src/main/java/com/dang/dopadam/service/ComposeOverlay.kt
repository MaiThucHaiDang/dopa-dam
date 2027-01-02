package com.dang.dopadam.service

import android.content.Context
import android.graphics.PixelFormat
import android.os.Build
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.ComposeView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import androidx.savedstate.SavedStateRegistry
import androidx.savedstate.SavedStateRegistryController
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.dang.dopadam.ui.theme.DopaTheme

/** Lifecycle for a Compose view living in a window that has no Activity. One per overlay. */
private class OverlayOwner : LifecycleOwner, SavedStateRegistryOwner, ViewModelStoreOwner {
    private val registry = LifecycleRegistry(this)
    private val savedState = SavedStateRegistryController.create(this)
    override val lifecycle: Lifecycle get() = registry
    override val savedStateRegistry: SavedStateRegistry get() = savedState.savedStateRegistry
    override val viewModelStore = ViewModelStore()

    fun start() {
        savedState.performRestore(null)
        registry.currentState = Lifecycle.State.RESUMED
    }

    fun destroy() {
        registry.currentState = Lifecycle.State.DESTROYED
        viewModelStore.clear()
    }
}

/**
 * A Compose window above every app: of the accessibility service, or with the "display over other apps" permission
 * ([forAccessibility]). [params] decides its size and whether it takes touches and keys.
 */
class ComposeOverlay(
    service: Context,
    val params: WindowManager.LayoutParams,
    private val onKey: ((KeyEvent) -> Boolean)? = null,
    content: @Composable () -> Unit,
) {
    private val windowManager = service.getSystemService(WindowManager::class.java)
    private val owner = OverlayOwner()
    private val frame = object : FrameLayout(service) {
        override fun dispatchKeyEvent(event: KeyEvent): Boolean = onKey?.invoke(event) == true || super.dispatchKeyEvent(event)
    }
    private var shown = false
    val view: View get() = frame

    init {
        frame.addView(ComposeView(service).apply { setContent { DopaTheme { content() } } })
        frame.setViewTreeLifecycleOwner(owner)
        frame.setViewTreeSavedStateRegistryOwner(owner)
        frame.setViewTreeViewModelStoreOwner(owner)
    }

    fun show() {
        if (shown) return
        owner.start()
        // The window token can be gone when the service is being shut down.
        shown = runCatching { windowManager.addView(frame, params) }.isSuccess
    }

    fun update() {
        if (shown) runCatching { windowManager.updateViewLayout(frame, params) }
    }

    fun dismiss() {
        if (shown) runCatching { windowManager.removeView(frame) }
        shown = false
        owner.destroy()
    }

    companion object {
        /** Whose windows these are; set by the service that runs the guard. */
        var forAccessibility = true

        /** The whole screen, cutout and bars included. */
        fun fullScreen(flags: Int = 0) = base(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT, flags)

        fun small(flags: Int = 0) = base(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, flags)

        /** Never takes a touch or a key away from the app below. */
        const val PASS_THROUGH = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE

        /** Takes touches on itself only, and no keys. */
        const val TOUCH_ONLY = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL

        /** InputManager.getMaximumObscuringOpacityForTouch() of every phone so far. */
        private const val SEE_THROUGH = 0.8f

        private fun base(w: Int, h: Int, flags: Int) = WindowManager.LayoutParams(
            w, h,
            if (forAccessibility) WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY else WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED or flags,
            PixelFormat.TRANSLUCENT,
        ).apply {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                fitInsetsTypes = 0
            } else {
                @Suppress("DEPRECATION")
                this.flags = this.flags or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
            }
            // From Android 12 on touches reach the app below an ordinary window only if it can be seen through.
            if (!forAccessibility && flags and PASS_THROUGH == PASS_THROUGH && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) alpha = SEE_THROUGH
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
    }
}
