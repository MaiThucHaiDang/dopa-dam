package com.dang.dopadam.ui

import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dang.dopadam.core.Tag

private val LEVEL_LABELS = listOf("Lần đầu trong giờ", "Lần 2 và 3", "Từ lần 4", "Đang học")

/** "Mức cản trở": how hard the wall is. */
@Composable
fun FrictionScreen(vm: MainViewModel, onBack: () -> Unit) {
    val settings by vm.settings.collectAsStateWithLifecycle()
    val locks = remember(settings) { mutableStateListOf(*settings.lockSeconds.toTypedArray()) }
    var budget by remember(settings) { mutableIntStateOf(settings.budgetMinutes) }
    var gameDelay by remember(settings) { mutableIntStateOf(settings.tagDelays[Tag.GAME.id] ?: 0) }
    var entDelay by remember(settings) { mutableIntStateOf(settings.tagDelays[Tag.ENTERTAINMENT.id] ?: 0) }
    val changed = settings.copy(
        lockSeconds = locks.toList(),
        budgetMinutes = budget,
        tagDelays = (settings.tagDelays + mapOf(Tag.GAME.id to gameDelay, Tag.ENTERTAINMENT.id to entDelay)).filterValues { it > 0 },
    )

    SubPage("Mức cản trở", onBack) {
        Muted("Siết chặt thì có hiệu lực ngay. Nới lỏng thì phải chờ 60 giây và gõ câu xác nhận.")
        SectionCard("Ngân sách mỗi ngày") {
            Stepper("Phút giải trí", budget, 0..600, 15) { budget = it }
            Muted(if (budget == 0) "Đang tắt: hồ không có vạch, không tính ngày giữ đập." else "Dùng hết số này thì không vào được nữa, tới 4 giờ sáng. Lúc đó cũng không tăng thêm được.")
        }
        SectionCard("Nút Vào khóa bao lâu (giây)") {
            LEVEL_LABELS.forEachIndexed { i, label -> Stepper(label, locks[i], 0..300, 5) { locks[i] = it } }
        }
        SectionCard("Tường rơi sau bao lâu (giây)") {
            Stepper("Game", gameDelay, 0..120, 5) { gameDelay = it }
            Stepper("Giải trí", entDelay, 0..120, 5) { entDelay = it }
            Muted("Game cần thời gian tải; tường rơi sớm quá sẽ bị màn hình tải che mất.")
        }
        BigButton("Lưu", enabled = changed != settings) { vm.saveSettings(changed) }
    }
}

@Composable
private fun Stepper(label: String, value: Int, range: IntRange, step: Int, onChange: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        FilledTonalIconButton(onClick = { onChange((value - step).coerceIn(range)) }, modifier = Modifier.semantics { contentDescription = "Giảm $label" }, enabled = value > range.first) { Text("−", style = MaterialTheme.typography.titleLarge) }
        Text("$value", style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center, modifier = Modifier.widthIn(min = 52.dp))
        FilledTonalIconButton(onClick = { onChange((value + step).coerceIn(range)) }, modifier = Modifier.semantics { contentDescription = "Tăng $label" }, enabled = value < range.last) { Text("+", style = MaterialTheme.typography.titleLarge) }
    }
}
