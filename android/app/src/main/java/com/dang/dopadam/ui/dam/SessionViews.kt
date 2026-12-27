// What floats over an app while its gate is open: the timer pill, the banners, the last ten seconds, the burst.
package com.dang.dopadam.ui.dam

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dang.dopadam.logic.countdownText
import com.dang.dopadam.ui.theme.Tokens
import kotlinx.coroutines.delay
import kotlin.math.PI
import kotlin.math.sin

/** A small dam with water behind it; [level] 0..1 is the time left. */
fun DrawScope.drawTinyDam(level: Float, t: Float, path: Path, water: Color = Tokens.Accent) {
    val u = size.width / 24f
    val wall = Path().apply {
        moveTo(13.5f * u, 3 * u)
        lineTo(17 * u, 3 * u)
        cubicTo(17.4f * u, 11 * u, 19 * u, 17 * u, 22.5f * u, 21.5f * u)
        lineTo(12.5f * u, 21.5f * u)
        close()
    }
    val top = mix(20.5f * u, 5 * u, clamp01(level))
    path.setWave(1.5f * u, 13.6f * u, top, 21.5f * u, 0.7f * u, 9 * u, t, 0.5f, u)
    drawPath(path, water)
    drawPath(wall, Tokens.StoneLight)
    clipPath(wall) {
        for (i in 1..4) drawLine(Tokens.StoneDark, Offset(12 * u, 3 * u + i * 3.7f * u), Offset(23 * u, 3 * u + i * 3.7f * u), 0.9f * u)
    }
}

/** Minutes and seconds left, draggable, a tap offers to close the dam early. */
@Composable
fun TimerPill(remainingMs: Long, totalMs: Long, onDrag: (dx: Float, dy: Float) -> Unit, onDrop: () -> Unit, onClose: () -> Unit) {
    var open by remember { mutableStateOf(false) }
    LaunchedEffect(open) {
        if (open) {
            delay(5000)
            open = false
        }
    }
    val urgent = remainingMs <= 60_000
    // Up for the whole visit, over a video: it redraws once a second with the numbers and moves only when touched.
    val seconds by rememberSeconds(open && rememberMotionAllowed())
    val path = remember { Path() }
    val shape = RoundedCornerShape(18.dp)
    Row(
        Modifier
            .clip(shape)
            .background(Color(0xE607151D))
            .border(1.dp, (if (urgent) Tokens.Danger else Tokens.StoneLight).copy(alpha = 0.5f), shape)
            .pointerInput(Unit) { detectDragGestures(onDragEnd = onDrop) { change, d -> change.consume(); onDrag(d.x, d.y) } }
            .clickable { open = !open }
            .padding(horizontal = 11.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        Canvas(Modifier.size(20.dp)) { drawTinyDam(remainingMs.toFloat() / totalMs.coerceAtLeast(1), seconds, path, if (urgent) Tokens.Danger else Tokens.Accent) }
        Text(
            countdownText(remainingMs),
            color = if (urgent) Tokens.Danger else Tokens.Text,
            style = TextStyle(fontFamily = MaterialTheme.typography.labelLarge.fontFamily, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"),
        )
        AnimatedVisibility(open) {
            Text(
                "Đóng đập",
                color = Tokens.AccentText,
                style = MaterialTheme.typography.labelMedium,
                modifier = Modifier.clip(RoundedCornerShape(12.dp)).background(Tokens.Accent).clickable(onClick = onClose).padding(horizontal = 10.dp, vertical = 5.dp),
            )
        }
    }
}

data class BannerText(val title: String, val line: String, val left: Float)

const val BANNER_MS = 4200L

/** Drops from the top edge on two chains, stays a moment, goes back up. */
@Composable
fun MilestoneBanner(text: BannerText) {
    var down by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        down = true
        delay(BANNER_MS - 500)
        down = false
    }
    val motion = rememberMotionAllowed()
    val seconds by rememberSeconds(motion)
    val y by animateFloatAsState(if (down) 0f else -1f, tween(if (motion) 480 else 0, easing = FastOutSlowInEasing), label = "drop")
    val view = LocalView.current
    LaunchedEffect(Unit) { view.thud(Thud.HEAVY) }
    val path = remember { Path() }
    Column(
        Modifier.fillMaxWidth().graphicsLayer {
            translationY = y * 210.dp.toPx()
            rotationZ = if (motion) sin(seconds * 5f) * 1.4f * (1f - clamp01(seconds / 1.8f)) else 0f
        },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Canvas(Modifier.fillMaxWidth().height(34.dp)) {
            for (x in listOf(0.3f, 0.7f)) drawLine(Tokens.StoneLight, Offset(size.width * x, -120.dp.toPx()), Offset(size.width * x, size.height), 2.dp.toPx())
        }
        val shape = RoundedCornerShape(20.dp)
        Row(
            Modifier
                .padding(horizontal = 24.dp)
                .widthIn(max = 420.dp)
                .fillMaxWidth()
                .clip(shape)
                .background(Color(0xF50E222C))
                .border(1.5.dp, Tokens.StoneLight.copy(alpha = 0.55f), shape)
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Canvas(Modifier.size(46.dp)) { drawTinyDam(text.left, seconds, path) }
            Column {
                Text(text.title, style = MaterialTheme.typography.titleMedium)
                Text(text.line, color = Tokens.TextMuted, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

const val FINAL_SECONDS = 10

/**
 * The last ten seconds: the dam rises from the bottom, cracks a little more every second. It passes every touch
 * through, so the app stays usable until the end.
 */
@Composable
fun FinalCountdown(secondsLeft: Int) {
    val motion = rememberMotionAllowed()
    val seconds by rememberSeconds(motion)
    val view = LocalView.current
    LaunchedEffect(secondsLeft) { view.thud(if (secondsLeft <= 3) Thud.HEAVY else Thud.LIGHT) }
    val damage by animateFloatAsState(1f - secondsLeft / FINAL_SECONDS.toFloat(), tween(300), label = "damage")
    val cracks = remember { crackPattern() }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val w = constraints.maxWidth
        val h = (constraints.maxHeight * 0.36f).toInt()
        val art = rememberWall(w, (constraints.maxHeight * (1 - CREST)).toInt())
        Canvas(Modifier.fillMaxSize()) {
            val unit = 1.dp.toPx()
            val up = if (motion) easeOut(clamp01(seconds / 0.7f)) else 1f
            val top = size.height - h * up
            val tremble = if (secondsLeft <= 5 && motion) sin(seconds * 70f) * (6 - secondsLeft) * 0.45f * unit else 0f
            if (art != null) {
                translate(tremble, top) {
                    for (course in art.courses) if (course.top < h) drawImage(course.image, Offset(0f, course.top), alpha = 0.94f)
                    drawRect(Tokens.StoneLight, Offset(0f, -7 * unit), Size(size.width, 9 * unit))
                }
                translate(tremble, top) {
                    // Cracks are laid out for this strip, not for the whole screen.
                    val strip = Size(size.width, h.toFloat())
                    drawContext.size.let { full ->
                        drawContext.size = strip
                        drawCracks(cracks, damage, unit)
                        drawContext.size = full
                    }
                }
                val b = 84 * unit
                drawBeaver(Mood.PANIC, seconds, Rect(Offset(18 * unit + tremble, top - 7 * unit - b * 0.965f), Size(b, b)))
            }
        }
        val pulse by animateFloatAsState(if (secondsLeft % 2 == 0) 1f else 1.12f, tween(180), label = "pulse")
        Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(with(androidx.compose.ui.platform.LocalDensity.current) { h.toDp() }), contentAlignment = Alignment.Center) {
            Column(
                Modifier.clip(RoundedCornerShape(24.dp)).background(Color(0xE607151D)).padding(horizontal = 30.dp, vertical = 10.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    "$secondsLeft",
                    color = if (secondsLeft <= 3) Tokens.Danger else Tokens.Text,
                    style = MaterialTheme.typography.displayLarge,
                    modifier = Modifier.graphicsLayer { scaleX = pulse; scaleY = pulse },
                )
                Text(if (secondsLeft <= 3) "Nứt rồi, nứt rồi!" else "Đập sắp vỡ", color = Tokens.TextMuted, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

/** When the flood covers everything and the screen below can be changed. */
const val BURST_COVERED_MS = 750L
const val BURST_MS = 2100L

/** The dam gives way: stones fly, water covers the screen, then it clears to whatever is below. */
@Composable
fun Burst(title: String) {
    val motion = rememberMotionAllowed()
    val seconds by rememberSeconds(motion)
    val view = LocalView.current
    LaunchedEffect(Unit) {
        repeat(4) {
            view.thud(Thud.HEAVY)
            delay(110)
        }
    }
    val stones = remember { flyingStones() }
    val cracks = remember { crackPattern() }
    val path = remember { Path() }
    Box(Modifier.fillMaxSize()) {
        Canvas(Modifier.fillMaxSize()) {
            val t = if (motion) seconds else BURST_COVERED_MS / 1000f
            val out = part(t, (BURST_MS - 420) / 1000f, BURST_MS / 1000f)
            burst(t, 1f - out, stones, cracks, path)
        }
        Column(
            Modifier.align(Alignment.Center).padding(24.dp).graphicsLayer {
                val t = if (motion) seconds else 1f
                val pop = part(t, 0.3f, 0.62f)
                val s = if (pop < 1f) 0.4f + 0.75f * easeOut(pop) else 1f + 0.15f * (1 - part(t, 0.62f, 0.8f))
                scaleX = s
                scaleY = s
                alpha = pop * (1f - part(t, (BURST_MS - 420) / 1000f, (BURST_MS - 150) / 1000f))
                rotationZ = -4f
            },
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text("VỠ ĐẬP!", style = MaterialTheme.typography.displayLarge.copy(fontSize = 58.sp, lineHeight = 64.sp), textAlign = TextAlign.Center)
            Text(title, color = Tokens.Foam, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        }
    }
}

private fun DrawScope.burst(t: Float, solid: Float, stones: List<Flying>, cracks: List<Crack>, path: Path) {
    if (solid <= 0f) return
    val unit = 1.dp.toPx()
    val w = size.width
    val h = size.height
    drawRect(Color(0xFF05263A), alpha = solid)
    if (solid < 1f) {
        path.setWave(0f, w, h * (1 - solid) * 1.1f - 20 * unit, h, 12 * unit, 170 * unit, t, -0.6f, 8 * unit)
        return
    }
    val rush = easeOut(part(t, 0.06f, 0.7f))
    drawFlood(path, t, unit, rush)
    // White water where the breach is.
    val center = Offset(w / 2, h * 0.45f)
    if (rush < 1f) {
        for (i in 0 until 5) drawCircle(Tokens.Foam.copy(alpha = 0.32f * (1 - rush)), (0.12f + 0.2f * i) * h * (0.3f + rush), center)
    }
    val shown = part(t, 0f, 1.5f)
    for (f in stones) {
        val s = f.stone
        val x = (s.x + f.vx * t) * w
        val y = (s.y + f.vy * t + 1.35f * t * t) * h
        val sw = s.w * w
        val sh = s.h * h
        if (y > h + sh || x > w + sw || x < -2 * sw) continue
        rotate(Math.toDegrees((f.spin * t).toDouble()).toFloat(), Offset(x + sw / 2, y + sh / 2)) {
            drawRoundRect(
                androidx.compose.ui.graphics.lerp(Tokens.StoneDark, Tokens.StoneLight, s.tone * 0.8f),
                Offset(x + unit, y + unit), Size(sw - 2 * unit, sh - 2 * unit), CornerRadius(5 * unit), alpha = 1f - 0.4f * shown,
            )
            drawLine(Tokens.StoneLight.copy(alpha = 0.6f), Offset(x + 5 * unit, y + 2 * unit), Offset(x + sw - 5 * unit, y + 2 * unit), 1.6f * unit)
        }
    }
    if (t < 0.12f) drawCracks(cracks, 1f, unit)
    // Spray.
    for (i in 0 until 46) {
        val a = i * 2.399f
        val v = 0.5f + (i * 37 % 60) / 60f
        val d = v * t
        val px = center.x + kotlin.math.cos(a) * d * w * 1.1f
        val py = center.y + sin(a) * d * h * 0.6f + 0.9f * t * t * h
        drawCircle(Tokens.Foam.copy(alpha = 0.8f * (1 - shown)), (1.5f + i % 4) * unit, Offset(px, py))
    }
    if (t < 0.18f) drawRect(Tokens.Foam, alpha = 0.7f * sin(t / 0.18f * PI.toFloat()))
}
