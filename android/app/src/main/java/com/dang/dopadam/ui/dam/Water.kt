// Water: layered waves, bubbles, foam.
package com.dang.dopadam.ui.dam

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import com.dang.dopadam.ui.theme.Tokens
import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

private const val TAU = (2 * PI).toFloat()

/** Height of the surface at [x]: two sines that never line up, so the water does not look like a pattern. */
fun surface(x: Float, length: Float, t: Float, speed: Float): Float =
    0.65f * sin(TAU * (x / length + t * speed)) + 0.35f * sin(TAU * (x / (length * 0.57f) - t * speed * 0.7f) + 1.3f)

fun Path.setWave(left: Float, right: Float, top: Float, bottom: Float, amp: Float, length: Float, t: Float, speed: Float, step: Float) {
    rewind()
    moveTo(left, bottom)
    var x = left
    while (x < right) {
        lineTo(x, top + amp * surface(x, length, t, speed))
        x += step
    }
    lineTo(right, top + amp * surface(right, length, t, speed))
    lineTo(right, bottom)
    close()
}

/**
 * A body of water between [left] and [right] whose surface is at [top]. [t] is the time in seconds; [unit] is one dp.
 */
fun DrawScope.drawWater(path: Path, left: Float, right: Float, top: Float, bottom: Float, t: Float, unit: Float, calm: Float = 1f) {
    if (bottom <= top) return
    val amp = 4f * unit * calm
    val back = lerp(Tokens.WaterDeep, Tokens.Accent, 0.35f)
    path.setWave(left, right, top - 3 * unit, bottom, amp, 150 * unit, t, 0.16f, 6 * unit)
    drawPath(path, back.copy(alpha = 0.55f))
    path.setWave(left, right, top, bottom, amp * 0.9f, 110 * unit, t + 3f, -0.22f, 6 * unit)
    drawPath(
        path,
        Brush.verticalGradient(
            0f to lerp(Tokens.WaterDeep, Tokens.Accent, 0.72f),
            0.18f to lerp(Tokens.WaterDeep, Tokens.Accent, 0.38f),
            1f to Tokens.WaterDeep,
            startY = top, endY = bottom,
        ),
    )
    // A bright line where the surface catches the moon.
    path.rewind()
    var x = left
    path.moveTo(x, top + amp * 0.9f * surface(x, 110 * unit, t + 3f, -0.22f))
    while (x < right) {
        x = minOf(right, x + 6 * unit)
        path.lineTo(x, top + amp * 0.9f * surface(x, 110 * unit, t + 3f, -0.22f))
    }
    drawPath(path, Tokens.Foam.copy(alpha = 0.75f), style = Stroke(1.6f * unit))
}

/** Bubbles rising between [top] and [bottom]; each one loops on its own period. */
fun DrawScope.drawBubbles(left: Float, right: Float, top: Float, bottom: Float, t: Float, unit: Float, count: Int, seed: Int = 3) {
    if (bottom - top < 12 * unit) return
    val random = Random(seed)
    repeat(count) {
        val x = mix(left, right, random.nextFloat())
        val period = 4f + random.nextFloat() * 5f
        val phase = random.nextFloat()
        val r = (0.8f + random.nextFloat() * 1.8f) * unit
        val f = (t / period + phase) % 1f
        val y = mix(bottom, top + 5 * unit, f)
        drawCircle(Tokens.Foam.copy(alpha = 0.32f * sin(f * PI.toFloat())), r, Offset(x + sin(t * 1.4f + phase * TAU) * 3 * unit, y))
    }
}

/** Foam where falling water lands. */
fun DrawScope.drawFoam(center: Offset, spread: Float, t: Float, unit: Float, strength: Float = 1f, seed: Int = 9) {
    val random = Random(seed)
    repeat(16) {
        val phase = random.nextFloat()
        val f = (t * (0.8f + random.nextFloat() * 0.6f) + phase) % 1f
        val dir = random.nextFloat() * 2 - 1
        val x = center.x + dir * spread * f
        val y = center.y - sin(f * PI.toFloat()) * spread * 0.35f * random.nextFloat()
        drawCircle(Tokens.Foam.copy(alpha = 0.7f * (1 - f) * strength), (1.2f + 2.6f * (1 - f)) * unit, Offset(x, y))
    }
}

/** The whole view under water, after the dam has given way. */
fun DrawScope.drawFlood(path: Path, t: Float, unit: Float, rise: Float) {
    val top = mix(size.height + 20 * unit, -30 * unit, rise)
    drawRect(Color(0xFF05263A), Offset(0f, maxOf(0f, top)), Size(size.width, size.height))
    path.setWave(0f, size.width, top - 14 * unit, size.height, 12 * unit, 210 * unit, t, 0.5f, 8 * unit)
    drawPath(path, Tokens.Foam.copy(alpha = 0.5f))
    path.setWave(0f, size.width, top, size.height, 13 * unit, 170 * unit, t, -0.6f, 8 * unit)
    drawPath(path, Brush.verticalGradient(listOf(lerp(Tokens.WaterDeep, Tokens.Accent, 0.6f), Color(0xFF06283C)), startY = maxOf(0f, top), endY = size.height))
    drawBubbles(0f, size.width, maxOf(0f, top), size.height, t * 2.2f, unit * 1.8f, 34)
}
