// Time and haptics for the dam scenes. Everything that moves asks here whether it may.
package com.dang.dopadam.ui.dam

import android.content.Context
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.platform.LocalContext
import com.dang.dopadam.DopaDamApp

/** False when the phone's animations are off (animator scale 0) or the user turned the effects off in DopaDam. */
fun motionAllowed(context: Context): Boolean {
    val scale = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
    val app = context.applicationContext as? DopaDamApp
    return scale > 0f && app?.repository?.prefs?.effects != false
}

@Composable
fun rememberMotionAllowed(): Boolean {
    val context = LocalContext.current
    return remember { motionAllowed(context) }
}

/**
 * Seconds since the first frame, updated every frame while [running]. Read it inside draw code only, so a frame
 * redraws and never recomposes. Stops by itself when the window is not drawn (no frames are produced).
 */
@Composable
fun rememberSeconds(running: Boolean = true): State<Float> {
    val seconds = remember { mutableFloatStateOf(0f) }
    LaunchedEffect(running) {
        if (!running) return@LaunchedEffect
        val base = seconds.floatValue
        var first = -1L
        while (true) {
            withFrameNanos { now ->
                if (first < 0) first = now
                seconds.floatValue = base + (now - first) / 1_000_000_000f
            }
        }
    }
    return seconds
}

enum class Thud { LIGHT, HEAVY }

/** Uses the phone's own haptics (no permission); silent when the user turned them off. */
fun View.thud(kind: Thud) {
    val app = context.applicationContext as? DopaDamApp
    if (app?.repository?.prefs?.haptics == false) return
    performHapticFeedback(
        when (kind) {
            Thud.LIGHT -> HapticFeedbackConstants.CLOCK_TICK
            Thud.HEAVY -> HapticFeedbackConstants.LONG_PRESS
        },
    )
}

fun clamp01(x: Float) = x.coerceIn(0f, 1f)

/** Progress 0..1 of the part [from, to] of a longer animation. */
fun part(t: Float, from: Float, to: Float) = clamp01((t - from) / (to - from))

fun easeOut(x: Float) = 1f - (1f - x) * (1f - x) * (1f - x)

fun easeIn(x: Float) = x * x

fun mix(a: Float, b: Float, t: Float) = a + (b - a) * t
