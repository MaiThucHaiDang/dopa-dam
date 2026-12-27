// Hải Ly, the dam's guard: strict, a little funny, never insulting.
package com.dang.dopadam.ui.dam

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import com.dang.dopadam.ui.theme.Tokens
import kotlin.math.abs
import kotlin.math.sin

enum class Mood { STERN, HAPPY, PANIC, SLEEPY }

private val Fur = Color(0xFF8B5E40)
private val FurDark = Color(0xFF5F3E2A)
private val FurLight = Color(0xFFD9B48C)
private val Ink = Color(0xFF1A1310)

@Composable
fun Beaver(mood: Mood, modifier: Modifier = Modifier) {
    val seconds by rememberSeconds(rememberMotionAllowed())
    Canvas(modifier.aspectRatio(1f)) { drawBeaver(mood, seconds, Rect(Offset.Zero, size)) }
}

/** Drawn on a 100 x 100 grid inside [box]. */
fun DrawScope.drawBeaver(mood: Mood, t: Float, box: Rect) {
    val u = box.width / 100f
    val shake = if (mood == Mood.PANIC) sin(t * 34f) * 0.8f else 0f
    val breath = sin(t * if (mood == Mood.PANIC) 9f else 2f) * 0.7f
    fun p(x: Float, y: Float) = Offset(box.left + (x + shake) * u, box.top + y * u)
    fun s(w: Float, h: Float) = Size(w * u, h * u)
    fun oval(c: Color, cx: Float, cy: Float, rx: Float, ry: Float) = drawOval(c, p(cx - rx, cy - ry), s(rx * 2, ry * 2))
    fun line(c: Color, x1: Float, y1: Float, x2: Float, y2: Float, w: Float) = drawLine(c, p(x1, y1), p(x2, y2), w * u, StrokeCap.Round)

    // Tail: a flat paddle that slaps the ground when he is strict.
    val slap = when (mood) {
        Mood.STERN -> -22f + 10f * abs(sin(t * 2.4f))
        Mood.HAPPY -> -20f + 12f * sin(t * 7f)
        Mood.PANIC -> -30f + 16f * sin(t * 20f)
        Mood.SLEEPY -> -12f
    }
    rotate(slap, p(70f, 86f)) {
        drawRoundRect(FurDark, p(68f, 78f), s(27f, 15f), CornerRadius(7f * u))
        for (i in 0..3) line(Fur.copy(alpha = 0.6f), 73f + i * 6f, 80f, 76f + i * 6f, 91f, 0.9f)
    }
    // Feet and body.
    oval(FurDark, 38f, 95f, 11f, 4.5f)
    oval(FurDark, 62f, 95f, 11f, 4.5f)
    oval(Fur, 50f, 73f + breath * 0.4f, 26f, 23f)
    oval(FurLight, 50f, 77f + breath * 0.4f, 17f, 17f)
    // Safety vest.
    val vest = Path().apply {
        moveTo(p(27f, 62f).x, p(27f, 62f).y)
        lineTo(p(41f, 57f).x, p(41f, 57f).y)
        lineTo(p(40f, 92f).x, p(40f, 92f).y)
        lineTo(p(27f, 86f).x, p(27f, 86f).y)
        close()
        moveTo(p(73f, 62f).x, p(73f, 62f).y)
        lineTo(p(59f, 57f).x, p(59f, 57f).y)
        lineTo(p(60f, 92f).x, p(60f, 92f).y)
        lineTo(p(73f, 86f).x, p(73f, 86f).y)
        close()
    }
    drawPath(vest, Color(0xFFFF8A3D))
    line(Color(0xFFF7F3C6), 28f, 76f, 40f, 78f, 2.6f)
    line(Color(0xFFF7F3C6), 72f, 76f, 60f, 78f, 2.6f)

    // Head.
    val hy = breath
    oval(FurDark, 29f, 27f + hy, 6.5f, 6.5f)
    oval(FurDark, 71f, 27f + hy, 6.5f, 6.5f)
    oval(FurLight, 29f, 27.5f + hy, 3.4f, 3.4f)
    oval(FurLight, 71f, 27.5f + hy, 3.4f, 3.4f)
    oval(Fur, 50f, 40f + hy, 25f, 21f)
    // Helmet.
    drawArc(Tokens.Power, 180f, 180f, true, p(28f, 9f + hy), s(44f, 34f))
    drawRoundRect(Color(0xFFE7A93A), p(24f, 24.5f + hy), s(52f, 4.6f), CornerRadius(2.3f * u))
    drawRoundRect(Color(0xFFFFE0A0), p(47f, 9.5f + hy), s(6f, 15f), CornerRadius(3f * u))

    // Eyes.
    val ey = 38f + hy
    when (mood) {
        Mood.STERN -> {
            for (x in listOf(40f, 60f)) {
                oval(Color.White, x, ey, 4.6f, 4.2f)
                oval(Ink, x + (50f - x) * 0.1f, ey + 0.6f, 2.3f, 2.5f)
            }
            line(FurDark, 33.5f, 31.5f + hy, 45.5f, 35.5f + hy, 3.2f)
            line(FurDark, 66.5f, 31.5f + hy, 54.5f, 35.5f + hy, 3.2f)
        }
        Mood.HAPPY -> for (x in listOf(40f, 60f)) {
            drawArc(Ink, 195f, 150f, false, p(x - 4.5f, ey - 3f), s(9f, 8f), style = Stroke(2.2f * u, cap = StrokeCap.Round))
        }
        Mood.PANIC -> for (x in listOf(40f, 60f)) {
            oval(Color.White, x, ey - 0.5f, 6.4f, 6.8f)
            oval(Ink, x + sin(t * 11f), ey, 1.9f, 1.9f)
        }
        Mood.SLEEPY -> {
            for (x in listOf(40f, 60f)) line(Ink, x - 4f, ey + 1f, x + 4f, ey + 1.6f, 2f)
        }
    }
    // Muzzle, nose, the famous teeth.
    oval(FurLight, 50f, 49f + hy, 13.5f, 8.5f)
    val open = if (mood == Mood.PANIC) 3.5f else 0f
    if (mood == Mood.PANIC) oval(Ink, 50f, 55.5f + hy, 5.5f, 4.5f)
    drawRoundRect(Color(0xFFFFFBEF), p(45.4f, 52f + hy + open * 0.3f), s(4.4f, 7.2f), CornerRadius(1.2f * u))
    drawRoundRect(Color(0xFFFFFBEF), p(50.2f, 52f + hy + open * 0.3f), s(4.4f, 7.2f), CornerRadius(1.2f * u))
    oval(Ink, 50f, 45f + hy, 4.4f, 3f)
    if (mood == Mood.HAPPY) {
        drawArc(Ink, 20f, 140f, false, p(41f, 44f + hy), s(18f, 9.5f), style = Stroke(1.4f * u, cap = StrokeCap.Round))
    } else if (mood != Mood.PANIC) {
        line(Ink, 43f, 53.4f + hy, 57f, 53.4f + hy, 1.4f)
    }

    // Arms.
    when (mood) {
        Mood.STERN -> {
            line(FurDark, 28f, 68f, 58f, 75f, 8f)
            line(Fur, 72f, 68f, 42f, 76f, 8f)
        }
        Mood.HAPPY -> {
            line(Fur, 28f, 67f, 17f, 53f + sin(t * 7f) * 2f, 7.5f)
            line(Fur, 72f, 67f, 83f, 53f - sin(t * 7f) * 2f, 7.5f)
        }
        Mood.PANIC -> {
            line(Fur, 28f, 66f, 24f, 47f, 7.5f)
            line(Fur, 72f, 66f, 76f, 47f, 7.5f)
        }
        Mood.SLEEPY -> {
            line(Fur, 28f, 68f, 38f, 82f, 7.5f)
            line(Fur, 72f, 68f, 62f, 82f, 7.5f)
        }
    }
}
