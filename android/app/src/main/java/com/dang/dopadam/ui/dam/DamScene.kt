// The picture on the first tab: the reservoir fills with the day's entertainment, the turbine makes "điện".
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

private fun DrawScope.ridge(path: Path, base: Float, height: Float, seed: Int, color: Color, foot: Float) {
    val random = Random(seed)
    path.rewind()
    path.moveTo(0f, foot)
    var x = 0f
    path.lineTo(0f, base)
    var up = true
    while (x < size.width) {
        val step = size.width * (0.08f + random.nextFloat() * 0.1f)
        val y = if (up) base - height * (0.5f + random.nextFloat() * 0.5f) else base - height * random.nextFloat() * 0.35f
        path.quadraticTo(x + step * 0.5f, if (up) y + height * 0.1f else y, minOf(size.width, x + step), y)
        x += step
        up = !up
    }
    path.lineTo(size.width, foot)
    path.close()
    drawPath(path, color)
}

private fun DrawScope.scene(level: Float, power: Float, spinning: Boolean, mood: Mood, t: Float, stones: List<Stone>, path: Path, face: Path) {
    val w = size.width
    val h = size.height
    val unit = 1.dp.toPx()

    // Night sky.
    drawRect(Brush.verticalGradient(0f to Color(0xFF06121C), 0.55f to Color(0xFF0D3346), 1f to Color(0xFF124457)))
    val random = Random(4)
    repeat(42) {
        val twinkle = 0.35f + 0.35f * sin(t * (0.6f + random.nextFloat()) + it)
        drawCircle(Tokens.Foam.copy(alpha = twinkle), (0.5f + random.nextFloat() * 0.9f) * unit, Offset(random.nextFloat() * w, random.nextFloat() * h * 0.42f))
    }
    val moon = Offset(w * 0.84f, h * 0.2f)
    drawCircle(Brush.radialGradient(listOf(Tokens.Foam.copy(alpha = 0.28f), Color.Transparent), moon, 62 * unit), 62 * unit, moon)
    drawCircle(Color(0xFFEAF7FB), 17 * unit, moon)
    drawCircle(Color(0xFFCFE3EA), 3.4f * unit, Offset(moon.x - 5 * unit, moon.y - 3 * unit))
    drawCircle(Color(0xFFCFE3EA), 2.2f * unit, Offset(moon.x + 6 * unit, moon.y + 5 * unit))
    ridge(path, h * 0.56f, h * 0.24f, 31, Color(0xFF0E3040), h)
    ridge(path, h * 0.66f, h * 0.18f, 12, Color(0xFF0A2431), h)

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
    drawWater(path, 0f, up + 4 * unit, top, h, t, unit)
    drawBubbles(0f, up, top, h, t, unit, 16)

    // River below the dam.
    drawWater(path, up, w, river, h, t * 1.3f, unit, calm = 0.55f)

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
        drawRect(Color(0xFF16232A), Offset(up - 6 * unit, crest), Size(dw, dh))
        for (s in stones) drawStone(s, up - 6 * unit + s.x * dw, crest + s.y * dh, s.w * dw, s.h * dh)
        // The far side falls into shadow.
        drawRect(Brush.horizontalGradient(listOf(Color.Transparent, Color(0xB3050E14)), startX = w * 0.5f, endX = toe), Offset(up, crest), Size(dw, dh))
    }
    // Crest road and railing.
    drawRoundRect(Tokens.StoneLight, Offset(up - 5 * unit, crest - 5 * unit), Size(crestEnd - up + 11 * unit, 7 * unit), CornerRadius(2 * unit))
    var rx = up - 2 * unit
    while (rx < crestEnd + 4 * unit) {
        drawLine(Tokens.StoneLight, Offset(rx, crest - 5 * unit), Offset(rx, crest - 12 * unit), 1.3f * unit)
        rx += 6 * unit
    }
    drawLine(Tokens.StoneLight, Offset(up - 4 * unit, crest - 12 * unit), Offset(crestEnd + 5 * unit, crest - 12 * unit), 1.5f * unit, StrokeCap.Round)

    // Depth marks on the wet side: quarter, half, three quarters, full.
    for (i in 1..4) {
        val y = mix(low, full, i / 4f)
        val c = if (i == 4) Tokens.Danger else Tokens.Foam
        drawLine(c.copy(alpha = 0.85f), Offset(up - (if (i % 2 == 0) 12 else 8) * unit, y), Offset(up - 2 * unit, y), 1.7f * unit, StrokeCap.Round)
    }

    // Over the budget the lake runs over the crest.
    if (level > 1f) {
        val flow = part(level, 1f, 1.08f)
        path.rewind()
        path.moveTo(up, crest - 6 * unit)
        path.lineTo(crestEnd + 2 * unit, crest - 6 * unit)
        path.cubicTo(w * 0.63f, h * 0.6f, w * 0.705f, h * 0.82f, toe + 4 * unit, river + 6 * unit)
        drawPath(path, Tokens.Accent.copy(alpha = 0.75f * flow), style = Stroke(9 * unit, cap = StrokeCap.Round))
        drawPath(path, Tokens.Foam.copy(alpha = 0.8f * flow), style = Stroke(3 * unit, cap = StrokeCap.Round, pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(14 * unit, 9 * unit), -t * 90 * unit)))
        drawFoam(Offset(toe + 8 * unit, river + 4 * unit), 30 * unit, t, unit, flow)
    }

    // Powerhouse.
    val hx = w * 0.72f
    val hy = h * 0.68f
    val hw = w * 0.21f
    val hh = river - hy + 4 * unit
    drawRoundRect(Color(0xFF1D333E), Offset(hx, hy), Size(hw, hh), CornerRadius(4 * unit))
    drawRoundRect(Color(0xFF31505E), Offset(hx - 4 * unit, hy - 5 * unit), Size(hw + 8 * unit, 8 * unit), CornerRadius(3 * unit))
    val lit = (power * 6).toInt().coerceIn(if (power > 0f) 1 else 0, 6)
    val cell = hw * 0.14f
    for (i in 0 until 6) {
        val x = hx + hw * 0.5f + (i % 3) * cell * 1.25f
        val y = hy + 10 * unit + (i / 3) * cell * 1.35f
        val on = i < lit
        if (on) drawCircle(Brush.radialGradient(listOf(Tokens.Power.copy(alpha = 0.35f), Color.Transparent), Offset(x + cell / 2, y + cell / 2), cell * 1.6f), cell * 1.6f, Offset(x + cell / 2, y + cell / 2))
        drawRoundRect(if (on) Tokens.Power else Color(0xFF10232C), Offset(x, y), Size(cell, cell), CornerRadius(1.5f * unit))
    }
    val wheel = minOf(hh * 0.42f, hw * 0.24f)
    val speed = if (spinning) 1.1f else 0.12f + 0.2f * power
    drawTurbine(Offset(hx + hw * 0.25f, hy + hh * 0.52f), wheel, t * 360f * speed, blades = 7)
    drawFoam(Offset(hx + hw * 0.25f, river + 4 * unit), 20 * unit, t * if (spinning) 1.6f else 0.7f, unit, if (spinning) 1f else 0.55f, seed = 14)

    // Power line.
    val px = w * 0.965f
    val py = h * 0.5f
    val steel = Color(0xFF6E8D9A)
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
    // A little mist over the water.
    drawRect(Brush.verticalGradient(listOf(Color.Transparent, lerp(Tokens.Bg, Tokens.WaterDeep, 0.2f).copy(alpha = 0.55f)), startY = h * 0.86f, endY = h), Offset(0f, h * 0.86f), Size(w, h * 0.14f))
}
