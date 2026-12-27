// The wall that drops in front of an app, and the two ways it opens.
package com.dang.dopadam.ui.dam

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.dang.dopadam.ui.theme.Tokens
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

/** How the wall leaves: up (Thoát) or aside, with water rushing through (Vào). */
enum class Opening { LIFT, GATE }

const val OPENING_MS = 520L

private const val COURSE_GAP = 0.06f
private const val COURSE_FALL = 0.23f

/** Where the wall begins, as a fraction of the height: above it are the lake and the guard. */
const val CREST = 0.2f

/** The last painted wall: painting takes tens of milliseconds, and the same phone always needs the same wall. */
object WallCache {
    private var art: WallArt? = null

    fun peek(w: Int, h: Int): WallArt? = art?.takeIf { it.width == w && it.height == h }

    suspend fun get(w: Int, h: Int, density: Density): WallArt =
        peek(w, h) ?: withContext(Dispatchers.Default) { paintWall(w, h, density) }.also { art = it }
}

@Composable
fun rememberWall(width: Int, height: Int): WallArt? {
    val density = LocalDensity.current
    var art by remember(width, height) { mutableStateOf(WallCache.peek(width, height)) }
    LaunchedEffect(width, height) { if (art == null && width > 0 && height > 0) art = WallCache.get(width, height, density) }
    return art
}

/**
 * Full screen and opaque from the first frame (the app behind must not show). [opening] starts the way out, during
 * which the stage becomes transparent. [breath] moves the lake slowly while the user waits.
 */
@Composable
fun WallStage(opening: Opening?, breath: Boolean, mood: Mood, modifier: Modifier = Modifier) {
    val motion = rememberMotionAllowed()
    val seconds by rememberSeconds(motion)
    val view = LocalView.current
    BoxWithConstraints(modifier.fillMaxSize()) {
        val w = constraints.maxWidth
        val h = constraints.maxHeight
        val art = rememberWall(w, (h * (1 - CREST)).toInt())
        var landedFrom by remember { mutableFloatStateOf(-1f) }
        var openedAt by remember { mutableFloatStateOf(-1f) }
        if (art != null && landedFrom < 0f) landedFrom = seconds
        if (opening != null && openedAt < 0f) openedAt = seconds
        LaunchedEffect(art != null) {
            if (art == null || !motion) return@LaunchedEffect
            delay((COURSE_FALL * 1000).toLong())
            repeat(WALL_COURSES) { k ->
                view.thud(if (k == WALL_COURSES - 1) Thud.HEAVY else Thud.LIGHT)
                delay((COURSE_GAP * 1000).toLong())
            }
        }
        val path = remember { Path() }
        Canvas(Modifier.fillMaxSize()) {
            val t = seconds
            val fall = if (!motion) 99f else if (landedFrom < 0f) -1f else t - landedFrom
            val open = if (opening == null) 0f else if (!motion) 1f else clamp01((t - openedAt) / (OPENING_MS / 1000f))
            stage(art, t, fall, opening, open, breath, mood, path)
        }
    }
}

private fun DrawScope.stage(art: WallArt?, t: Float, fall: Float, opening: Opening?, open: Float, breath: Boolean, mood: Mood, path: Path) {
    val unit = 1.dp.toPx()
    val crest = size.height * CREST
    val solid = 1f - part(open, 0.15f, 0.9f)
    if (solid <= 0f) return

    // The lake behind the wall. It rises and falls with the breath.
    drawRect(Brush.verticalGradient(0f to Color(0xFF06121C), CREST to Color(0xFF0D3346), 1f to Color(0xFF08202C)), alpha = solid)
    if (opening == null || open < 0.5f) {
        val swell = if (breath) sin(t * PI.toFloat() / 4f - PI.toFloat() / 2) * 9 * unit else 0f
        drawWater(path, 0f, size.width, crest - 26 * unit - swell, size.height, t, unit)
    }
    if (opening == Opening.GATE) drawFlood(path, t, unit, part(open, 0f, 0.35f) * solid + (1 - solid) * 0f)

    if (art == null || fall < 0f) return
    var shake = 0f
    for (k in 0 until WALL_COURSES) {
        val since = fall - (k * COURSE_GAP + COURSE_FALL)
        if (since in 0f..0.2f) shake += sin(since * 95f) * (1f - since / 0.2f) * 3f * unit
    }
    val lift = if (opening == Opening.LIFT) -easeIn(open) * (size.height + 40 * unit) else 0f
    val aside = if (opening == Opening.GATE) easeIn(open) * size.width * 0.62f else 0f

    fun wall() {
        art.courses.forEachIndexed { c, course ->
            val k = WALL_COURSES - 1 - c // the bottom course lands first
            val start = k * COURSE_GAP
            val p = part(fall, start, start + COURSE_FALL)
            if (p <= 0f) return@forEachIndexed
            val since = fall - start - COURSE_FALL
            val bounce = if (since in 0f..0.16f) -sin(since / 0.16f * PI.toFloat()) * 6 * unit else 0f
            val drop = -(crest + course.top + course.image.height) * (1 - easeIn(p))
            drawImage(course.image, Offset(0f, crest + course.top + drop + bounce))
        }
    }

    translate(shake * 0.4f, shake + lift) {
        if (aside > 0f) {
            val mid = size.width / 2
            translate(left = -aside) { clipRect(0f, 0f, mid, size.height) { wall() } }
            translate(left = aside) { clipRect(mid, 0f, size.width, size.height) { wall() } }
        } else {
            wall()
        }
        // The coping and the guard on it, once the last course is down.
        val topDown = part(fall, (WALL_COURSES - 1) * COURSE_GAP + COURSE_FALL, (WALL_COURSES - 1) * COURSE_GAP + COURSE_FALL + 0.22f)
        if (topDown > 0f && aside == 0f) {
            drawRect(Tokens.StoneLight, Offset(0f, crest - 7 * unit), Size(size.width, 9 * unit), alpha = topDown)
            drawRect(Tokens.StoneDark, Offset(0f, crest + 2 * unit), Size(size.width, 2.5f * unit), alpha = topDown)
            val b = minOf(crest * 0.62f, 104 * unit)
            val hop = (1 - easeOut(topDown)) * -30 * unit
            drawBeaver(mood, t, Rect(Offset(size.width - b - 22 * unit, crest - 7 * unit - b * 0.965f + hop), Size(b, b)))
        }
    }

    // Dust where a course hits.
    if (opening == null) {
        val random = Random(17)
        art.courses.forEachIndexed { c, course ->
            val since = fall - ((WALL_COURSES - 1 - c) * COURSE_GAP + COURSE_FALL)
            repeat(9) {
                val x = random.nextFloat() * size.width
                val r = (6 + random.nextFloat() * 16) * unit
                val dy = random.nextFloat() * 16 * unit
                if (since in 0f..0.5f) {
                    val f = since / 0.5f
                    drawCircle(Tokens.StoneLight.copy(alpha = 0.2f * (1 - f)), r * (0.5f + f), Offset(x, crest + course.top + course.image.height - dy * f))
                }
            }
        }
    } else if (opening == Opening.LIFT) {
        // Drips from the rising wall.
        val random = Random(23)
        repeat(22) {
            val x = random.nextFloat() * size.width
            val from = random.nextFloat() * 0.4f
            val f = part(open, from, from + 0.6f)
            if (f > 0f) drawCircle(Tokens.Accent.copy(alpha = 0.7f * (1 - f)), 2.2f * unit, Offset(x, size.height + lift + f * 160 * unit))
        }
    }
}
