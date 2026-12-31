// The picture on the first tab: a reservoir among karst hills. It fills with the day's entertainment, jade while within
// the budget and red with silt over it; the turbine makes "điện".
package com.dang.dopadam.ui.dam

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.dang.dopadam.ui.theme.Tokens
import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

/**
 * [level] is used / budget (1 = full, more = over the crest); [power] 0..1 lights the powerhouse; [spinning] turns
 * the wheel fast (a study session is running).
 */
@Composable
fun DamScene(level: Float, power: Float, spinning: Boolean, mood: Mood, modifier: Modifier = Modifier) {
    val seconds by rememberSeconds(rememberMotionAllowed())
    val shown by animateFloatAsState(level.coerceIn(0f, 1.15f), tween(1100), label = "level")
    val stones = remember { stoneLayout(11, 5, 21) }
    val path = remember { Path() }
    val face = remember { Path() }
    Canvas(modifier) { scene(shown, power, spinning, mood, seconds, stones, path, face) }
}

/** One still picture of the scene, for the home screen widget. */
fun paintDam(width: Int, height: Int, density: Float, level: Float, energy: Int): ImageBitmap {
    val image = ImageBitmap(width, height)
    val mood = if (level >= 1f) Mood.PANIC else if (energy > 0 && level < 0.5f) Mood.HAPPY else Mood.STERN
    CanvasDrawScope().draw(Density(density), LayoutDirection.Ltr, androidx.compose.ui.graphics.Canvas(image), Size(width.toFloat(), height.toFloat())) {
        scene(level.coerceIn(0f, 1.15f), energy / 12f, false, mood, 1.7f, stoneLayout(11, 5, 21), Path(), Path())
    }
    return image
}

/** A line of karst hills: steep, rounded, uneven. */
private fun DrawScope.hills(path: Path, base: Float, rise: Float, step: Float, seed: Int, color: Color) {
    val random = Random(seed)
    path.rewind()
    path.moveTo(-step, size.height)
    path.lineTo(-step, base)
    var x = -step
    while (x < size.width + step) {
        val wide = step * (0.55f + random.nextFloat() * 0.8f)
        val top = base - rise * (0.35f + random.nextFloat() * 0.65f)
        path.cubicTo(x + wide * 0.16f, top + rise * 0.12f, x + wide * 0.3f, top, x + wide * 0.5f, top)
        path.cubicTo(x + wide * 0.74f, top, x + wide * 0.8f, base - rise * 0.2f, x + wide, base - rise * 0.12f * random.nextFloat())
        x += wide
    }
    path.lineTo(size.width + step * 2, size.height)
    path.close()
    drawPath(path, color)
}

/** Morning mist lying in the valley. */
private fun DrawScope.mist(top: Float, bottom: Float, strength: Float) {
    val clear = Tokens.Foam.copy(alpha = 0f)
    drawRect(Brush.verticalGradient(0f to clear, 0.7f to Tokens.Foam.copy(alpha = strength), 1f to clear, startY = top, endY = bottom), Offset(0f, top), Size(size.width, bottom - top))
}

private fun DrawScope.scene(level: Float, power: Float, spinning: Boolean, mood: Mood, t: Float, stones: List<Stone>, path: Path, face: Path) {
    val w = size.width
    val h = size.height
    val unit = 1.dp.toPx()

    val red = part(level, 0.92f, 1.02f)
    drawRect(Brush.verticalGradient(0f to Tokens.Bg, 0.62f to lerp(Tokens.WaterDeep, Tokens.Foam, 0.16f), 1f to lerp(Tokens.WaterDeep, Tokens.Foam, 0.16f)))
    val step = (w * 0.3f).coerceIn(80 * unit, 170 * unit)
    hills(path, h * 0.6f, h * 0.27f, step, 12, lerp(Tokens.WaterDeep, Tokens.Foam, 0.07f))
    mist(h * 0.36f, h * 0.66f, 0.2f)
    hills(path, h * 0.72f, h * 0.24f, step * 1.25f, 31, lerp(Tokens.Bg, Tokens.WaterDeep, 0.62f))
    mist(h * 0.52f, h * 0.78f, 0.12f)
    hills(path, h * 0.86f, h * 0.18f, step * 1.5f, 8, lerp(Tokens.Bg, Tokens.WaterDeep, 0.22f))

    val crest = h * 0.36f
    val foot = h * 0.98f
    val up = w * 0.49f // the wet side
    val crestEnd = w * 0.59f
    val toe = w * 0.82f
    val river = h * 0.86f

    // Reservoir.
    val full = crest + 9 * unit
    val low = h * 0.83f
    val top = if (level <= 1f) mix(low, full, level) else mix(full, crest - 3 * unit, part(level, 1f, 1.06f))
    drawWater(path, 0f, up + 4 * unit, top, h, t, unit, red = red)
    drawBubbles(0f, up, top, h, t, unit, 16)

    // River below the dam.
    drawWater(path, up, w, river, h, t * 1.3f, unit, calm = 0.55f, red = red)

    // The dam.
    face.rewind()
    face.moveTo(up, crest)
    face.lineTo(crestEnd, crest)
    face.cubicTo(w * 0.615f, h * 0.62f, w * 0.69f, h * 0.84f, toe, foot)
    face.lineTo(toe, h)
    face.lineTo(up - 6 * unit, h)
    face.close()
    clipPath(face) {
        val dw = toe - up + 6 * unit
        val dh = h - crest
        drawRect(Tokens.StoneDark, Offset(up - 6 * unit, crest), Size(dw, dh))
        for (s in stones) drawStone(s, up - 6 * unit + s.x * dw, crest + s.y * dh, s.w * dw, s.h * dh)
        // The far side falls into shadow.
        drawRect(Brush.horizontalGradient(listOf(Color.Transparent, Color(0x800F2B26)), startX = w * 0.5f, endX = toe), Offset(up, crest), Size(dw, dh))
    }
    // Crest road and railing.
    drawRoundRect(Tokens.StoneLight, Offset(up - 5 * unit, crest - 5 * unit), Size(crestEnd - up + 11 * unit, 7 * unit), CornerRadius(2 * unit))
    var rx = up - 2 * unit
    while (rx < crestEnd + 4 * unit) {
        drawLine(Tokens.StoneLight, Offset(rx, crest - 5 * unit), Offset(rx, crest - 12 * unit), 1.3f * unit)
        rx += 6 * unit
    }
    drawLine(Tokens.StoneLight, Offset(up - 4 * unit, crest - 12 * unit), Offset(crestEnd + 5 * unit, crest - 12 * unit), 1.5f * unit, StrokeCap.Round)

    // The staff gauge: a painted board in the water, red in the last quarter.
    val board = 11 * unit
    val bx = up - 24 * unit
    drawRect(Tokens.Text, Offset(bx, full - 4 * unit), Size(board, h - full))
    for (i in 0 until 20) {
        val y = mix(full, low, i / 20f)
        val long = i % 5 == 0
        val mark = if (long) board else board * 0.55f
        drawRect(if (i < 5) Tokens.Silt else Tokens.Bg, Offset(bx + board - mark, y), Size(mark, (low - full) / 40f))
    }
    // Seen through the water below the surface.
    if (h > top + 4 * unit) drawRect(lerp(Tokens.WaterDeep, Tokens.Silt, red).copy(alpha = 0.72f), Offset(bx - unit, top + 4 * unit), Size(board + 2 * unit, h - top - 4 * unit))

    // Over the budget the lake runs over the crest.
    if (level > 1f) {
        val flow = part(level, 1f, 1.08f)
        path.rewind()
        path.moveTo(up, crest - 6 * unit)
        path.lineTo(crestEnd + 2 * unit, crest - 6 * unit)
        path.cubicTo(w * 0.63f, h * 0.6f, w * 0.705f, h * 0.82f, toe + 4 * unit, river + 6 * unit)
        drawPath(path, lerp(Tokens.Accent, Tokens.SiltLight, red).copy(alpha = 0.9f * flow), style = Stroke(9 * unit, cap = StrokeCap.Round))
        drawPath(path, Tokens.Foam.copy(alpha = 0.8f * flow), style = Stroke(3 * unit, cap = StrokeCap.Round, pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(14 * unit, 9 * unit), -t * 90 * unit)))
        drawFoam(Offset(toe + 8 * unit, river + 4 * unit), 30 * unit, t, unit, flow)
    }

    // Powerhouse.
    val hx = w * 0.72f
    val hy = h * 0.68f
    val hw = w * 0.21f
    val hh = river - hy + 4 * unit
    drawRect(Tokens.StoneDark, Offset(hx, hy), Size(hw, hh))
    drawRect(lerp(Tokens.StoneDark, Tokens.Bg, 0.45f), Offset(hx, hy), Size(hw * 0.46f, hh))
    drawRect(lerp(Tokens.StoneLight, Tokens.Text, 0.2f), Offset(hx - 4 * unit, hy - 5 * unit), Size(hw + 8 * unit, 7 * unit))
    val lit = (power * 6).toInt().coerceIn(if (power > 0f) 1 else 0, 6)
    val cell = hw * 0.14f
    for (i in 0 until 6) {
        val x = hx + hw * 0.5f + (i % 3) * cell * 1.25f
        val y = hy + 10 * unit + (i / 3) * cell * 1.35f
        val on = i < lit
        drawRect(if (on) Tokens.Power else lerp(Tokens.Bg, Tokens.WaterDeep, 0.5f), Offset(x, y), Size(cell, cell))
    }
    val wheel = minOf(hh * 0.42f, hw * 0.24f)
    val speed = if (spinning) 1.1f else 0.12f + 0.2f * power
    drawTurbine(Offset(hx + hw * 0.25f, hy + hh * 0.52f), wheel, t * 360f * speed, blades = 7)
    drawFoam(Offset(hx + hw * 0.25f, river + 4 * unit), 20 * unit, t * if (spinning) 1.6f else 0.7f, unit, if (spinning) 1f else 0.55f, seed = 14)

    // Power line.
    val px = w * 0.965f
    val py = h * 0.5f
    val steel = Tokens.StoneLight
    drawLine(steel, Offset(px - 7 * unit, river), Offset(px, py), 1.4f * unit)
    drawLine(steel, Offset(px + 7 * unit, river), Offset(px, py), 1.4f * unit)
    drawLine(steel, Offset(px - 10 * unit, py + 12 * unit), Offset(px + 10 * unit, py + 12 * unit), 1.4f * unit)
    path.rewind()
    path.moveTo(hx + hw, hy)
    path.quadraticTo(hx + hw + 4 * unit, hy - 2 * unit, px - 10 * unit, py + 12 * unit)
    drawPath(path, steel, style = Stroke(1.1f * unit))
    if (lit > 0) {
        val f = (t * (0.35f + 0.5f * power)) % 1f
        val glow = sin(f * PI.toFloat())
        drawCircle(Tokens.Power.copy(alpha = glow), 2.4f * unit, Offset(mix(hx + hw, px - 10 * unit, f), mix(hy, py + 12 * unit, f)))
    }

    // The guard stands on the crest.
    val b = 58 * unit
    drawBeaver(mood, t, Rect(Offset((up + crestEnd) / 2 - b / 2, crest - 8 * unit - b * 0.96f), Size(b, b)))
}
