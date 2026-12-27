// The turbine wheel, alone or as the focus dial.
package com.dang.dopadam.ui.dam

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.unit.dp
import com.dang.dopadam.ui.theme.Tokens
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/** A wheel of [blades] curved blades around a hub; [angle] in degrees. */
fun DrawScope.drawTurbine(center: Offset, radius: Float, angle: Float, blades: Int = 9, metal: Color = Tokens.StoneLight, glow: Color = Tokens.Accent) {
    drawCircle(Brush.radialGradient(listOf(lerp(Tokens.WaterDeep, glow, 0.25f), Tokens.Surface), center, radius), radius, center)
    val blade = Path().apply {
        moveTo(center.x, center.y - radius * 0.2f)
        cubicTo(
            center.x + radius * 0.34f, center.y - radius * 0.34f,
            center.x + radius * 0.4f, center.y - radius * 0.72f,
            center.x + radius * 0.12f, center.y - radius * 0.93f,
        )
        cubicTo(
            center.x + radius * 0.2f, center.y - radius * 0.66f,
            center.x + radius * 0.1f, center.y - radius * 0.42f,
            center.x - radius * 0.1f, center.y - radius * 0.24f,
        )
        close()
    }
    repeat(blades) { i ->
        rotate(angle + i * 360f / blades, center) {
            drawPath(blade, Brush.linearGradient(listOf(Tokens.Foam, metal, Tokens.StoneDark), Offset(center.x, center.y - radius), Offset(center.x + radius * 0.3f, center.y)))
        }
    }
    drawCircle(Tokens.StoneDark, radius * 0.27f, center)
    drawCircle(lerp(metal, Tokens.Foam, 0.3f), radius * 0.2f, center)
    drawCircle(Tokens.StoneDark, radius * 0.08f, center)
    drawCircle(metal.copy(alpha = 0.6f), radius, center, style = Stroke(radius * 0.045f))
}

/**
 * The focus dial: progress runs around the wheel like water in the casing. [spin] turns per second.
 */
@Composable
fun TurbineDial(progress: Float, spin: Float, modifier: Modifier = Modifier, ring: Color = Tokens.Accent) {
    val moving = rememberMotionAllowed() && spin > 0f
    val seconds by rememberSeconds(moving)
    Canvas(modifier.aspectRatio(1f)) {
        val unit = 1.dp.toPx()
        val r = size.minDimension / 2
        val stroke = 13 * unit
        val inset = stroke / 2 + 3 * unit
        drawArc(Tokens.SurfaceRaised, 0f, 360f, false, Offset(inset, inset), Size(size.width - 2 * inset, size.height - 2 * inset), style = Stroke(stroke))
        if (progress > 0f) {
            drawArc(
                Brush.sweepGradient(0f to lerp(Tokens.WaterDeep, ring, 0.6f), 0.75f to ring, 1f to Tokens.Foam, center = center),
                -90f, 360f * clamp01(progress), false, Offset(inset, inset), Size(size.width - 2 * inset, size.height - 2 * inset),
                style = Stroke(stroke, cap = StrokeCap.Round),
            )
            val a = (-90 + 360 * clamp01(progress)) * PI.toFloat() / 180
            drawCircle(Tokens.Foam, stroke * 0.34f, Offset(center.x + cos(a) * (r - inset), center.y + sin(a) * (r - inset)))
        }
        drawTurbine(center, r - stroke - 14 * unit, seconds * 360f * spin, glow = ring)
    }
}
