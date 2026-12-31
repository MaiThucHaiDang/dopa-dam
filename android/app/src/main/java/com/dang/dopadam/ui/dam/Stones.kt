// The stone wall: a seeded layout of cut stones, painted once into bitmaps, one per course, so a frame of the
// falling wall is a handful of image draws. Cracks and flying stones come from the same layout.
package com.dang.dopadam.ui.dam

import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import com.dang.dopadam.ui.theme.Tokens
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.random.Random

/** One stone, in fractions of the wall (0..1), so the layout does not depend on the screen. */
data class Stone(val course: Int, val x: Float, val y: Float, val w: Float, val h: Float, val tone: Float, val moss: Boolean)

/** Courses from the top (0) to the bottom, running bond, no overlaps, the full width covered. */
fun stoneLayout(courses: Int, perCourse: Int, seed: Int = 7): List<Stone> {
    val random = Random(seed)
    val heights = List(courses) { 0.85f + random.nextFloat() * 0.3f }
    val total = heights.sum()
    val out = ArrayList<Stone>()
    var y = 0f
    for (c in 0 until courses) {
        val h = heights[c] / total
        // Odd courses start with a half stone, so joints never line up.
        val widths = MutableList(perCourse + c % 2) { 0.75f + random.nextFloat() * 0.5f }
        if (c % 2 == 1) {
            widths[0] = widths[0] / 2
            widths[widths.lastIndex] = widths.last() / 2
        }
        val sum = widths.sum()
        var x = 0f
        widths.forEachIndexed { i, raw ->
            val w = if (i == widths.lastIndex) 1f - x else raw / sum
            out += Stone(c, x, y, w, h, random.nextFloat(), random.nextFloat() < 0.16f)
            x += w
        }
        y += h
    }
    return out
}

private fun stoneColor(tone: Float) = lerp(Tokens.StoneDark, Tokens.Stone, tone)

/** Paints one stone into a w x h box at (left, top). */
fun DrawScope.drawStone(stone: Stone, left: Float, top: Float, w: Float, h: Float) {
    val gap = minOf(w, h) * 0.035f + 1f
    val x = left + gap
    val y = top + gap
    val sw = w - 2 * gap
    val sh = h - 2 * gap
    if (sw <= 0f || sh <= 0f) return
    val r = CornerRadius(minOf(sw, sh) * 0.05f)
    val base = stoneColor(stone.tone)
    // Shadow edge, body, lit edge: enough to read as a cut block.
    drawRoundRect(Color(0xFF26352E), Offset(x, y + gap * 0.9f), Size(sw, sh), r)
    drawRoundRect(
        Brush.linearGradient(listOf(lerp(base, Tokens.StoneLight, 0.28f), base, lerp(base, Tokens.StoneDark, 0.55f)), Offset(x, y), Offset(x + sw * 0.7f, y + sh)),
        Offset(x, y), Size(sw, sh), r,
    )
    drawLine(Tokens.StoneLight.copy(alpha = 0.55f), Offset(x + r.x, y + 1f), Offset(x + sw - r.x, y + 1f), strokeWidth = maxOf(1.5f, gap * 0.5f), cap = StrokeCap.Round)
    drawLine(Tokens.StoneLight.copy(alpha = 0.25f), Offset(x + 1f, y + r.y), Offset(x + 1f, y + sh - r.y), strokeWidth = maxOf(1f, gap * 0.4f), cap = StrokeCap.Round)
    // Chisel marks and pits, always the same for the same stone.
    val random = Random((stone.x * 9973 + stone.y * 7919 + stone.tone * 104729).toInt())
    repeat(5) {
        val px = x + sw * (0.12f + random.nextFloat() * 0.76f)
        val py = y + sh * (0.18f + random.nextFloat() * 0.64f)
        val len = sw * (0.03f + random.nextFloat() * 0.07f)
        val angle = -0.5f + random.nextFloat() * 0.4f
        drawLine(
            Color(0xFF26352E).copy(alpha = 0.35f), Offset(px, py), Offset(px + cos(angle) * len, py + sin(angle) * len),
            strokeWidth = maxOf(1.2f, gap * 0.4f), cap = StrokeCap.Round,
        )
    }
    if (stone.moss) {
        val moss = Color(0xFF4C6B45)
        repeat(6) {
            val px = x + sw * (0.06f + random.nextFloat() * 0.5f)
            drawCircle(moss.copy(alpha = 0.35f), radius = sh * (0.05f + random.nextFloat() * 0.07f), center = Offset(px, y + sh * (0.9f - random.nextFloat() * 0.1f)))
        }
    }
}

/** The wall ready to draw: one bitmap per course. */
class WallArt(val width: Int, val height: Int, val stones: List<Stone>, val courses: List<Course>) {
    class Course(val top: Float, val image: ImageBitmap)
}

const val WALL_COURSES = 9

/** Slow enough (tens of ms) to run off the main thread. */
fun paintWall(width: Int, height: Int, density: Density, courses: Int = WALL_COURSES, perCourse: Int = 4): WallArt {
    val stones = stoneLayout(courses, perCourse)
    val painted = (0 until courses).map { c ->
        val row = stones.filter { it.course == c }
        val top = row.first().y * height
        val h = row.first().h * height
        val image = ImageBitmap(width, maxOf(1, h.toInt() + 3))
        CanvasDrawScope().draw(density, LayoutDirection.Ltr, Canvas(image), Size(image.width.toFloat(), image.height.toFloat())) {
            drawRect(Color(0xFF1C322B))
            for (s in row) drawStone(s, s.x * width, 0f, s.w * width, h)
        }
        WallArt.Course(top, image)
    }
    return WallArt(width, height, stones, painted)
}

// ---- Cracks ---------------------------------------------------------------------------------

/** A crack: a polyline in fractions of the wall that appears between [from] and [to] of the damage. */
data class Crack(val points: List<Offset>, val from: Float, val to: Float, val weight: Float)

/** Cracks spread from a point near the middle; each branch starts when its parent reaches it. */
fun crackPattern(seed: Int = 11): List<Crack> {
    val random = Random(seed)
    val out = ArrayList<Crack>()
    fun grow(start: Offset, angle: Float, length: Float, from: Float, weight: Float, depth: Int) {
        val steps = 6
        var a = angle
        var p = start
        val points = arrayListOf(p)
        repeat(steps) {
            a += (random.nextFloat() - 0.5f) * 0.9f
            // Screens are about twice as tall as wide: halve the vertical step so cracks look even.
            p = Offset(p.x + cos(a) * length / steps, p.y + sin(a) * length / steps * 0.55f)
            points += p
        }
        val to = minOf(1f, from + 0.35f)
        out += Crack(points, from, to, weight)
        if (depth > 0) {
            for (k in 1..2) {
                val at = 1 + random.nextInt(steps - 1)
                val side = if (k == 1) 1 else -1
                grow(points[at], a + side * (0.6f + random.nextFloat() * 0.6f), length * 0.6f, from + (to - from) * at / steps, weight * 0.6f, depth - 1)
            }
        }
    }
    val origin = Offset(0.52f, 0.42f)
    // 3 steps of 7 at a time, so the damage jumps around instead of turning like a clock hand.
    repeat(7) { i -> grow(origin, (i * 3 % 7) * 6.283f / 7 + random.nextFloat() * 0.5f, 0.62f, i * 0.07f, 1f, 2) }
    return out
}

/** Draws the part of the cracks that exists at damage [p] (0..1). */
fun DrawScope.drawCracks(cracks: List<Crack>, p: Float, unit: Float, light: Color = Tokens.Foam) {
    if (p <= 0f) return
    val path = Path()
    for (c in cracks) {
        val grown = clamp01((p - c.from) / (c.to - c.from))
        if (grown <= 0f) continue
        path.rewind()
        val last = (c.points.size - 1) * grown
        path.moveTo(c.points[0].x * size.width, c.points[0].y * size.height)
        for (i in 1 until c.points.size) {
            if (i - 1 >= last) break
            val f = clamp01(last - (i - 1))
            val a = c.points[i - 1]
            val b = c.points[i]
            path.lineTo(mix(a.x, b.x, f) * size.width, mix(a.y, b.y, f) * size.height)
        }
        val w = unit * 3.2f * c.weight * (0.5f + 0.5f * grown)
        drawPath(path, Color(0xE60B211D), style = Stroke(w, cap = StrokeCap.Round, join = StrokeJoin.Round))
        // Water glints through the wide ones.
        if (c.weight > 0.5f) drawPath(path, light.copy(alpha = 0.55f * p), style = Stroke(w * 0.28f, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

/** A stone thrown out by the flood: start, velocity (screens per second) and spin (radians per second). */
class Flying(val stone: Stone, val vx: Float, val vy: Float, val spin: Float)

fun flyingStones(seed: Int = 5): List<Flying> {
    val random = Random(seed)
    return stoneLayout(9, 5, seed).map { s ->
        val dx = s.x + s.w / 2 - 0.5f
        val dy = s.y + s.h / 2 - 0.45f
        val far = maxOf(0.12f, hypot(dx, dy))
        val push = 0.5f + random.nextFloat() * 0.9f
        Flying(s, dx / far * push, dy / far * push * 0.8f - 0.55f, (random.nextFloat() - 0.5f) * 9f)
    }
}
