// After the flood: the time chosen with Vào is over.
package com.dang.dopadam.ui

import androidx.compose.ui.graphics.lerp
import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import kotlinx.coroutines.delay
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dang.dopadam.logic.timeUpLine
import com.dang.dopadam.service.GuardService
import com.dang.dopadam.service.InstalledApps
import com.dang.dopadam.ui.dam.Flying
import com.dang.dopadam.ui.dam.Mood
import com.dang.dopadam.ui.dam.drawBeaver
import com.dang.dopadam.ui.dam.drawStone
import com.dang.dopadam.ui.dam.drawWater
import com.dang.dopadam.ui.dam.easeOut
import com.dang.dopadam.ui.dam.flyingStones
import com.dang.dopadam.ui.dam.mix
import com.dang.dopadam.ui.dam.part
import com.dang.dopadam.ui.dam.rememberMotionAllowed
import com.dang.dopadam.ui.dam.rememberSeconds
import com.dang.dopadam.ui.theme.Tokens

data class TimeUp(val label: String, val minutes: Int, val at: Long)

@Composable
fun TimeUpScreen(info: TimeUp, vm: MainViewModel, onDone: () -> Unit) {
    val context = LocalContext.current
    val dam by vm.dam.collectAsStateWithLifecycle()
    LaunchedEffect(info.at) {
        // The last minutes of the visit are written down while this screen opens.
        vm.refreshToday()
        delay(1200)
        vm.refreshToday()
    }
    val motion = rememberMotionAllowed()
    val seconds by rememberSeconds(motion)
    val stones = remember { flyingStones(8) }
    val path = remember { Path() }
    /** To the app used before the visit, or the home screen. */
    fun leave() {
        onDone()
        val before = GuardService.afterTimeUp?.let { InstalledApps.reopen(context, it) }
        val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (before == null || runCatching { context.startActivity(before) }.isFailure) context.startActivity(home)
    }
    BackHandler { leave() }
    Column(Modifier.fillMaxSize().background(Tokens.Bg)) {
        Canvas(Modifier.fillMaxWidth().weight(1f)) { rebuilding(if (motion) seconds else 99f, stones, path) }
        Column(
            Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 24.dp).padding(top = 18.dp, bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Hết giờ ${info.label}", style = MaterialTheme.typography.displaySmall)
            Text(timeUpLine(info.minutes, (info.at / 1000).toInt()), color = Tokens.TextMuted, style = MaterialTheme.typography.bodyLarge)
            if (dam.budgetMinutes > 0) {
                LevelBar(dam.level.toFloat(), Modifier.padding(top = 6.dp), color = if (dam.level >= 1) Tokens.SiltLight else Tokens.Accent)
                Muted("Hôm nay ${dam.usedMinutes.toInt()} trong ${dam.budgetMinutes} phút")
            }
            Box(Modifier.height(4.dp))
            BigButton("Lên bờ") { leave() }
            TextButton(onClick = {
                vm.startStudy(25, null)
                onDone()
            }) { Text("Tập trung 25 phút luôn") }
        }
    }
}

/** The stones come back and stack up again; the guard lands on top. */
private fun DrawScope.rebuilding(t: Float, stones: List<Flying>, path: Path) {
    val unit = 1.dp.toPx()
    drawRect(Brush.verticalGradient(listOf(Tokens.Bg, lerp(Tokens.WaterDeep, Tokens.Foam, 0.12f), Tokens.Bg)))
    val top = size.height * 0.38f
    val h = size.height * 0.54f
    val w = size.width * 0.74f
    val left = (size.width - w) / 2
    drawWater(path, 0f, size.width, size.height * mix(0.3f, 0.66f, easeOut(part(t, 0f, 1.6f))), size.height, t, unit)
    for ((i, f) in stones.withIndex()) {
        val s = f.stone
        // The bottom course first.
        val start = 0.35f + (8 - s.course) * 0.16f + (i % 5) * 0.03f
        val p = easeOut(part(t, start, start + 0.45f))
        if (p <= 0f) continue
        val away = 1f - p
        val x = left + s.x * w + f.vx * away * size.width * 0.8f
        val y = top + s.y * h - away * size.height * 0.7f
        rotate(f.spin * 40f * away, Offset(x + s.w * w / 2, y + s.h * h / 2)) { drawStone(s, x, y, s.w * w, s.h * h) }
    }
    drawWater(path, 0f, size.width, top + h - 8 * unit, size.height, t + 2f, unit)
    val land = easeOut(part(t, 2.1f, 2.5f))
    if (land > 0f) {
        val b = size.height * 0.25f
        drawBeaver(Mood.STERN, t, Rect(Offset(size.width / 2 - b / 2, top - b * 0.96f - (1 - land) * 60 * unit), Size(b, b)))
    }
}
