// FR08 on the phone: the same three charts as the agent, per day (14) or week (4), all devices merged.
package com.dang.dopadam.ui

import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.Lifecycle
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.data.DamState
import com.dang.dopadam.data.DayStat
import com.dang.dopadam.logic.OpenedMost
import com.dang.dopadam.logic.WeeklyProgress
import com.dang.dopadam.logic.progressRows
import com.dang.dopadam.logic.weeklyProgress
import com.dang.dopadam.service.InstalledApps
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dang.dopadam.ui.theme.Tokens
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow

/** Categorical slots validated against the dark surface (same as the agent's --dd-series-N). */
object ChartColors {
    val Series1 = Color(0xFF6BCBA9)
    val Series2 = Color(0xFFD97848)
    val Series3 = Color(0xFFF2BE4A)
    val Series4 = Color(0xFF8FB3C4)
    val Series5 = Color(0xFFB8B4A1)
}

data class ChartSeries(val label: String, val color: Color)

private data class Bucket(val label: String, val days: List<DayStat>)

private fun shortDay(day: String): String {
    val parts = day.split("-")
    return "${parts[2].toInt()}/${parts[1].toInt()}"
}

private fun niceMax(v: Double): Double {
    if (v <= 0) return 1.0
    val p = 10.0.pow(floor(log10(v)))
    return listOf(1.0, 2.0, 2.5, 5.0, 10.0).map { it * p }.first { it >= v }
}

@Composable
fun StatsScreen(vm: MainViewModel) {
    val app = LocalContext.current.applicationContext as DopaDamApp
    var stats by remember { mutableStateOf<List<DayStat>?>(null) }
    var budget by remember { mutableIntStateOf(0) }
    var weeks by remember { mutableStateOf(false) }
    var most by remember { mutableStateOf<List<OpenedMost>>(emptyList()) }
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    LaunchedEffect(resumes) {
        val now = System.currentTimeMillis()
        stats = app.repository.stats(now, 28)
        budget = app.repository.settings().budgetMinutes
        most = app.repository.openedMost(now)
    }
    var view by rememberSaveable { mutableIntStateOf(0) }
    val all = stats
    if (all == null) {
        TabPage("Thống kê") { Segments(listOf("Tổng quan", "Biểu đồ"), view) { view = it } }
        return
    }
    val buckets = if (weeks) {
        all.chunked(7).map { Bucket("${shortDay(it.first().day)}–${shortDay(it.last().day)}", it) }
    } else {
        all.takeLast(14).map { Bucket(shortDay(it.day), listOf(it)) }
    }
    val labels = buckets.map { it.label }
    fun sum(b: Bucket, f: (DayStat) -> Double) = b.days.sumOf(f)

    val dam by vm.dam.collectAsStateWithLifecycle()
    TabPage("Thống kê") {
        Segments(listOf("Tổng quan", "Biểu đồ"), view) { view = it }
        SegmentContent(view) { shown -> Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            if (shown == 0) {
                WeekCard(dam)
                if (all.isNotEmpty()) ProgressCard(weeklyProgress(all, all.last().day))
                OpenedMostCard(most)
                Muted("Gộp mọi thiết bị đã đồng bộ, 4 tuần gần nhất.")
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(Tokens.SpaceSm)) {
                    FilterChip(selected = !weeks, onClick = { weeks = false }, label = { Text("14 ngày") })
                    FilterChip(selected = weeks, onClick = { weeks = true }, label = { Text("4 tuần") })
                }
                BarChartCard(
                    "Lần bị chặn và lựa chọn",
                    labels,
                    listOf(ChartSeries("Thoát", ChartColors.Series1), ChartSeries("Vào", ChartColors.Series2), ChartSeries("Làm việc khác", ChartColors.Series3)),
                    listOf(
                        buckets.map { b -> sum(b) { it.exit.toDouble() } },
                        buckets.map { b -> sum(b) { it.enter.toDouble() } },
                        buckets.map { b -> sum(b) { it.alternative.toDouble() } },
                    ),
                    unit = "lần",
                )
                BarChartCard(
                    "Số giây trung bình đến lúc bấm Thoát",
                    labels,
                    listOf(ChartSeries("Giây đến Thoát", ChartColors.Series1)),
                    listOf(buckets.map { b -> val n = sum(b) { it.exitCount.toDouble() }; if (n > 0) sum(b) { it.exitSecondsSum } / n else 0.0 }),
                    unit = "giây",
                    decimals = true,
                )
                val groups = listOf(
                    ChartSeries("Giải trí", ChartColors.Series1) to listOf("entertainment"),
                    ChartSeries("Game", ChartColors.Series2) to listOf("game"),
                    ChartSeries("Học tập", ChartColors.Series3) to listOf("study"),
                    ChartSeries("Công việc", ChartColors.Series4) to listOf("work"),
                    ChartSeries("Khác", ChartColors.Series5) to listOf("communication", "utility"),
                )
                BarChartCard(
                    "Thời gian dùng theo tag",
                    labels,
                    groups.map { it.first },
                    groups.map { (_, tags) -> buckets.map { b -> sum(b) { d -> tags.sumOf { d.minutes[it] ?: 0.0 } } } },
                    unit = "phút",
                    reference = if (!weeks && budget > 0) budget.toDouble() to "Ngân sách $budget phút (Giải trí + Game)" else null,
                )
            }
        } }
    }
}

/** Seven small reservoirs: how full each day got. */
@Composable
private fun WeekCard(dam: DamState) {
    SectionCard("Bảy ngày qua") {
        val names = listOf("T2", "T3", "T4", "T5", "T6", "T7", "CN")
        val description = dam.week.joinToString("; ") { (day, minutes) -> "${shortDay(day)}: ${minutes.toInt()} phút" }
        Row(Modifier.fillMaxWidth().semantics { contentDescription = description }, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            for ((day, minutes) in dam.week) {
                val before = day < dam.firstDay
                val level = if (dam.budgetMinutes > 0) (minutes / dam.budgetMinutes).toFloat() else 0f
                val over = level > 1f
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text(if (before) "–" else "${minutes.toInt()}", style = MaterialTheme.typography.titleMedium, color = if (over) Tokens.Danger else Tokens.Text)
                    Canvas(Modifier.fillMaxWidth().height(110.dp)) {
                        drawRect(Color(0xFF0B211D))
                        if (!before) {
                            val h = size.height * level.coerceIn(0.04f, 1f)
                            drawRect(if (over) Tokens.Silt else Tokens.WaterDeep, Offset(0f, size.height - h), Size(size.width, h))
                            drawRect(if (over) Tokens.SiltLight else Tokens.Accent, Offset(0f, size.height - h), Size(size.width, 3.dp.toPx()))
                        }
                    }
                    Text(names[java.time.LocalDate.parse(day).dayOfWeek.value - 1], style = MaterialTheme.typography.labelMedium, color = if (before) Tokens.TextFaint else Tokens.TextMuted)
                }
            }
        }
        Text(
            when {
                dam.budgetMinutes <= 0 -> "Đặt ngân sách mỗi ngày trong Tôi → Mức cản trở để giữ chuỗi ngày."
                dam.streak == 0 -> "Hôm nay tràn đập rồi. Mai xây lại."
                else -> "Giữ đập ${dam.streak} ngày liền. Dài nhất: ${dam.bestStreak} ngày."
            },
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

@Composable
private fun OpenedMostCard(most: List<OpenedMost>) {
    val context = LocalContext.current
    SectionCard("Hay gõ cửa nhất") {
        if (most.isEmpty()) Muted("Chưa có lần nào. Đập đang buồn ngủ.")
        val top = most.maxOfOrNull { it.opens } ?: 1
        for (m in most) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(Modifier.fillMaxWidth()) {
                    Text(InstalledApps.label(context, m.obj), style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                    Muted("${m.opens} lần, quay đầu ${(m.exitRate * 100).toInt()}%")
                }
                LevelBar(m.opens.toFloat() / top)
            }
        }
    }
}

/** "Tiến bộ tuần này": the last 7 days against the 7 before (rules in logic/Progress.kt). */
@Composable
private fun ProgressCard(p: WeeklyProgress) {
    SectionCard("Tiến bộ tuần này") {
        if (!p.enough) {
            Muted("Cần ít nhất 5 lần tường rơi trong mỗi tuần để so sánh. Tuần này: ${p.thisWeek.total}, tuần trước: ${p.lastWeek.total}.")
            return@SectionCard
        }
        for (row in progressRows(p)) {
            Column {
                Text(row.label, style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Bottom) {
                    Text(row.now, style = MaterialTheme.typography.headlineSmall)
                    Text("tuần trước ${row.before}", color = Tokens.TextMuted, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(bottom = 5.dp))
                }
                Muted(row.text)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BarChartCard(
    title: String,
    labels: List<String>,
    series: List<ChartSeries>,
    values: List<List<Double>>,
    unit: String,
    decimals: Boolean = false,
    reference: Pair<Double, String>? = null,
) {
    var selected by remember(labels) { mutableStateOf<Int?>(null) }
    var asTable by remember { mutableStateOf(false) }
    fun fmt(v: Double) = if (decimals && v < 10) "%.1f".format(v) else v.toInt().toString()
    val totals = labels.indices.map { c -> series.indices.sumOf { values[it][c] } }
    val max = niceMax(maxOf(totals.maxOrNull() ?: 0.0, reference?.first ?: 0.0))
    val density = LocalDensity.current

    SectionCard(title) {
        if (series.size > 1) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Tokens.SpaceMd)) {
                for (s in series) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(10.dp).background(s.color, MaterialTheme.shapes.extraSmall))
                        Text(" ${s.label}", style = MaterialTheme.typography.bodySmall, color = Tokens.TextMuted)
                    }
                }
            }
        }
        if (asTable) {
            labels.forEachIndexed { c, label ->
                Text("$label: " + series.indices.joinToString(", ") { "${series[it].label} ${fmt(values[it][c])} $unit" }, style = MaterialTheme.typography.bodySmall)
            }
        } else if (totals.all { it <= 0 }) {
            Muted("Chưa có số liệu.")
        } else {
            val description = "$title: " + labels.indices.joinToString("; ") { c -> "${labels[c]} ${fmt(totals[c])} $unit" }
            Canvas(
                Modifier
                    .fillMaxWidth()
                    .height(180.dp)
                    .semantics { contentDescription = description }
                    .pointerInput(labels) {
                        detectTapGestures { pos -> selected = (pos.x / (size.width / labels.size)).toInt().coerceIn(0, labels.size - 1) }
                    },
            ) {
                val bottomPad = with(density) { 4.dp.toPx() }
                val plotH = size.height - bottomPad
                val band = size.width / labels.size
                val barW = minOf(band * 0.6f, with(density) { 22.dp.toPx() })
                val gap = with(density) { 2.dp.toPx() }
                val radius = with(density) { 4.dp.toPx() }
                fun y(v: Double) = (plotH - (v / max) * plotH).toFloat()
                for (t in listOf(0.0, max / 2, max)) {
                    drawLine(Tokens.Border, Offset(0f, y(t)), Offset(size.width, y(t)), strokeWidth = 1f)
                }
                for (c in labels.indices) {
                    val x = band * c + (band - barW) / 2
                    var base = 0.0
                    val parts = series.indices.map { it to values[it][c] }.filter { it.second > 0 }
                    parts.forEachIndexed { i, (s, v) ->
                        val top = y(base + v)
                        val bottom = y(base) - if (i > 0) gap else 0f
                        base += v
                        val h = (bottom - top).coerceAtLeast(1f)
                        if (i == parts.lastIndex) {
                            val path = Path().apply {
                                addRoundRect(
                                    RoundRect(
                                        left = x, top = top, right = x + barW, bottom = top + h,
                                        topLeftCornerRadius = CornerRadius(radius), topRightCornerRadius = CornerRadius(radius),
                                    ),
                                )
                            }
                            drawPath(path, series[s].color)
                        } else {
                            drawRect(series[s].color, Offset(x, top), Size(barW, h))
                        }
                    }
                    if (c == selected) {
                        drawLine(Tokens.TextFaint, Offset(band * c + band / 2, 0f), Offset(band * c + band / 2, plotH), strokeWidth = 1f)
                    }
                }
                reference?.let { (v, _) ->
                    drawLine(
                        Tokens.TextMuted, Offset(0f, y(v)), Offset(size.width, y(v)), strokeWidth = 3f,
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(14f, 10f)),
                    )
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Muted(labels.first())
                Muted("Tối đa ${fmt(max)} $unit")
                Muted(labels.last())
            }
            reference?.let { Muted("Đường gạch: ${it.second}") }
            val c = selected
            if (c != null) {
                Text(
                    "${labels[c]}: " + series.indices.joinToString(", ") { "${series[it].label} ${fmt(values[it][c])} $unit" },
                    style = MaterialTheme.typography.bodySmall,
                )
            } else {
                Muted("Chạm vào một cột để xem số liệu.")
            }
        }
        TextButton(onClick = { asTable = !asTable }) { Text(if (asTable) "Xem biểu đồ" else "Xem dạng bảng") }
    }
}
