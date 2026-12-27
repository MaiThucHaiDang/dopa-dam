// Tab "Tập trung": the turbine runs while the user studies. The weekly timetable has its own page.
package com.dang.dopadam.ui

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dang.dopadam.core.MANUAL_STUDY_MINUTES
import com.dang.dopadam.core.STUDY_LABEL_MAX
import com.dang.dopadam.core.StudyRule
import com.dang.dopadam.core.formatStudyDays
import com.dang.dopadam.core.shortDate
import com.dang.dopadam.core.takeCodePoints
import com.dang.dopadam.logic.KWH_STUDY
import com.dang.dopadam.logic.STUDY_BLOCK_MINUTES
import com.dang.dopadam.logic.countdownText
import com.dang.dopadam.ui.dam.TurbineDial
import com.dang.dopadam.ui.theme.Tokens
import kotlinx.coroutines.delay
import java.time.LocalDate

private val WEEKDAYS = listOf(1 to "T2", 2 to "T3", 3 to "T4", 4 to "T5", 5 to "T6", 6 to "T7", 7 to "CN")
private const val DIAL_MINUTES = 120f

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FocusScreen(vm: MainViewModel, openSchedule: () -> Unit) {
    val today by vm.today.collectAsStateWithLifecycle()
    val dam by vm.dam.collectAsStateWithLifecycle()
    val rules by vm.studyRules.collectAsStateWithLifecycle()
    var minutes by rememberSaveable { mutableIntStateOf(25) }
    var label by rememberSaveable { mutableStateOf("") }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val study = today.study
    // A weekly window starts and ends with the clock, not with a change in the data.
    LaunchedEffect(Unit) {
        var ticks = 0
        while (true) {
            now = System.currentTimeMillis()
            if (ticks++ % 15 == 0) vm.refreshToday()
            delay(1000)
        }
    }
    val endsAt = study.endsAt
    val running = study.active && endsAt != null && endsAt > now

    TabPage("Tập trung") {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            val progress = if (running) {
                val start = dam.studyStartedAt ?: (endsAt!! - 25 * 60_000L)
                1f - (endsAt!! - now).toFloat() / (endsAt - start).coerceAtLeast(1)
            } else {
                minutes / DIAL_MINUTES
            }
            TurbineDial(progress, if (running) 0.55f else 0.04f, Modifier.widthIn(max = 280.dp).fillMaxWidth(0.74f))
            Text(
                if (running) countdownText(endsAt!! - now) else "$minutes phút",
                style = MaterialTheme.typography.displayMedium, modifier = Modifier.padding(top = 10.dp),
            )
            Text(
                if (running) "Đang học: ${study.label ?: "không nhãn"}" else "Học xong được ${(minutes / STUDY_BLOCK_MINUTES) * KWH_STUDY} kWh",
                color = Tokens.TextMuted, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center,
            )
        }
        if (running) {
            SectionCard("Thêm giờ") {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (m in MANUAL_STUDY_MINUTES) OutlinedButton(onClick = { vm.startStudy(m, study.label) }) { Text("$m phút") }
                }
            }
            Muted("Trong lúc này tường khóa 30 giây, chỉ mở 5 hoặc 10 phút, và mọi cài đặt làm yếu đập đều bị khóa.")
            TextButton(onClick = vm::stopStudy, modifier = Modifier.align(Alignment.CenterHorizontally)) { Text("Kết thúc sớm", color = Tokens.TextMuted) }
        } else {
            FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)) {
                for (m in MANUAL_STUDY_MINUTES) FilterChip(selected = minutes == m, onClick = { minutes = m }, label = { Text("$m phút") })
            }
            Slider(value = minutes.toFloat(), onValueChange = { minutes = (it / 5).toInt() * 5 }, valueRange = 10f..DIAL_MINUTES)
            OutlinedTextField(
                value = label,
                onValueChange = { label = it.takeCodePoints(STUDY_LABEL_MAX) },
                label = { Text("Học gì? (không bắt buộc)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            BigButton("Chạy tuabin") {
                vm.startStudy(minutes, label.trim().ifEmpty { null })
                label = ""
            }
        }
        SectionCard(null) {
            MenuRow(DamIcons.Calendar, "Lịch học cố định", if (rules.isEmpty()) "Chưa có khung giờ nào" else "${rules.size} khung giờ mỗi tuần", onClick = openSchedule)
        }
    }
}

private fun hm(h: Int, m: Int) = "%02d:%02d".format(h, m)

/** Weekly study windows. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ScheduleScreen(vm: MainViewModel, onBack: () -> Unit) {
    val context = LocalContext.current
    val rules by vm.studyRules.collectAsStateWithLifecycle()
    var days by remember { mutableStateOf(listOf(1, 2, 3, 4, 5)) }
    var start by remember { mutableStateOf("19:30") }
    var end by remember { mutableStateOf("22:00") }
    var ruleLabel by remember { mutableStateOf("") }

    fun pickTime(current: String, onPicked: (String) -> Unit) {
        val (h, m) = current.split(":").map { it.toInt() }
        TimePickerDialog(context, { _, hour, minute -> onPicked(hm(hour, minute)) }, h, m, true).show()
    }

    fun pickSkipDay(rule: StudyRule) {
        val now = LocalDate.now()
        DatePickerDialog(context, { _, y, month, d -> vm.skipStudyDay(rule, LocalDate.of(y, month + 1, d).toString()) }, now.year, now.monthValue - 1, now.dayOfMonth)
            .apply { datePicker.minDate = System.currentTimeMillis() - 1000 }.show()
    }

    SubPage("Lịch học cố định", onBack) {
        Muted("Đến giờ là tuabin tự chạy. Xóa, rút ngắn hoặc bỏ qua hôm nay đều phải xác nhận.")
        if (rules.isEmpty()) SectionCard(null) { Muted("Chưa có khung giờ nào.") }
        val todayDate = LocalDate.now().toString()
        for (rule in rules) {
            SectionCard("${rule.start} – ${rule.end}") {
                Text(formatStudyDays(rule.days) + (rule.label?.let { " · $it" } ?: ""), color = Tokens.TextMuted)
                val upcoming = rule.exceptions.filter { it >= todayDate }
                if (upcoming.isNotEmpty()) Muted("Bỏ qua: ${upcoming.joinToString(", ") { shortDate(it) }}")
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton(onClick = { pickSkipDay(rule) }) { Text("Bỏ qua một ngày") }
                    TextButton(onClick = { vm.deleteStudyRule(rule) }) { Text("Xóa", color = Tokens.TextMuted) }
                }
            }
        }
        SectionCard("Thêm khung giờ") {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for ((d, name) in WEEKDAYS) FilterChip(selected = d in days, onClick = { days = if (d in days) days - d else days + d }, label = { Text(name) })
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { pickTime(start) { start = it } }) { Text("Từ $start") }
                OutlinedButton(onClick = { pickTime(end) { end = it } }) { Text("Đến $end") }
            }
            OutlinedTextField(
                value = ruleLabel, onValueChange = { ruleLabel = it.takeCodePoints(STUDY_LABEL_MAX) }, label = { Text("Nhãn (không bắt buộc)") },
                singleLine = true, modifier = Modifier.fillMaxWidth(),
            )
            if (end < start) Muted("Khung này kéo qua nửa đêm.")
            BigButton("Thêm khung giờ", enabled = days.isNotEmpty() && start != end) {
                vm.addStudyRule(StudyRule("", days.sorted(), start, end, ruleLabel.trim().ifEmpty { null }, emptyList()))
                ruleLabel = ""
            }
        }
    }
}
