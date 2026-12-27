// Tab "Đập": the picture says how the day is going; below it only what matters right now.
package com.dang.dopadam.ui

import androidx.compose.ui.graphics.graphicsLayer
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dang.dopadam.BuildConfig
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.data.AllowWindowEntity
import com.dang.dopadam.logic.countdownText
import com.dang.dopadam.logic.lakeLine
import com.dang.dopadam.logic.rankOf
import com.dang.dopadam.logic.showUpdate
import com.dang.dopadam.service.GuardService
import com.dang.dopadam.service.InstalledApps
import com.dang.dopadam.service.Permissions
import com.dang.dopadam.sync.RemoteConfigStore
import com.dang.dopadam.ui.dam.DamScene
import com.dang.dopadam.ui.dam.Mood
import com.dang.dopadam.ui.dam.TurbineDial
import com.dang.dopadam.ui.theme.Tokens
import kotlinx.coroutines.delay

/** "Thoát" energy a good day brings; at this much every window of the powerhouse is lit. */
private const val BRIGHT_DAY_KWH = 12f

@Composable
fun HomeScreen(vm: MainViewModel, openGuide: () -> Unit, openFocus: () -> Unit, openBadges: () -> Unit) {
    val context = LocalContext.current
    val today by vm.today.collectAsStateWithLifecycle()
    val dam by vm.dam.collectAsStateWithLifecycle()
    val protection by vm.protection.collectAsStateWithLifecycle()
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        resumes++
        vm.refreshToday()
    }
    // The minutes used and a running session change without any event.
    LaunchedEffect(Unit) {
        while (true) {
            delay(20_000)
            vm.refreshToday()
        }
    }
    val accessibility = remember(resumes) { Permissions.accessibilityEnabled(context) }
    val missing = remember(resumes) {
        listOf(accessibility, Permissions.notificationsAllowed(context), Permissions.batteryUnrestricted(context)).count { !it }
    }
    val guarded = protection && accessibility
    val studying = today.study.active
    val mood = when {
        !guarded -> Mood.SLEEPY
        dam.level >= 1 -> Mood.PANIC
        studying || dam.energyToday > 0 && dam.level < 0.5 -> Mood.HAPPY
        else -> Mood.STERN
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val scene = maxOf(maxHeight * 0.47f, 270.dp)
        val scroll = rememberScrollState()
        Column(Modifier.fillMaxSize().verticalScroll(scroll)) {
            // The scene is far away: it moves at half the speed of what lies in front of it.
            Box(
                Modifier.fillMaxWidth().height(scene).graphicsLayer {
                    translationY = scroll.value * 0.5f
                    alpha = 1f - 0.6f * (scroll.value / size.height).coerceIn(0f, 1f)
                },
            ) {
                DamScene(dam.level.toFloat(), dam.energyToday / BRIGHT_DAY_KWH, studying, mood, Modifier.fillMaxSize())
                Column(Modifier.statusBarsPadding().padding(horizontal = 18.dp, vertical = 10.dp)) {
                    GuardChip(
                        when {
                            !protection -> "Bảo vệ đang tắt"
                            !accessibility -> "Đập chưa có người gác"
                            !GuardService.isRunning -> "Đang chờ hệ thống bật dịch vụ"
                            else -> "Đập đang canh"
                        },
                        guarded,
                    )
                    Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.padding(top = 10.dp)) {
                        Text("${rememberCounting(dam.usedMinutes.toInt())}", style = MaterialTheme.typography.displayLarge, color = if (dam.level >= 1) Tokens.Danger else Tokens.Text)
                        Text(
                            if (dam.budgetMinutes > 0) " / ${dam.budgetMinutes} phút" else " phút",
                            style = MaterialTheme.typography.titleMedium, color = Tokens.TextMuted, modifier = Modifier.padding(bottom = 9.dp),
                        )
                    }
                    Text(lakeLine(dam.level, studying, dam.budgetMinutes > 0), modifier = Modifier.fillMaxWidth(0.46f), style = MaterialTheme.typography.bodyMedium.copy(shadow = Shadow(Color(0xCC04121A), blurRadius = 14f)), color = Tokens.Foam)
                }
            }
            Column(
                Modifier
                    .offset(y = (-22).dp)
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp))
                    .background(Tokens.Bg)
                    .padding(horizontal = 18.dp)
                    .padding(top = 20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                if (missing > 0) {
                    SectionCard("Còn $missing bước cần làm", color = Tokens.DangerSoft) {
                        Muted("Thiếu quyền thì tường không rơi được, hoặc máy sẽ tự tắt DopaDam.")
                        Button(onClick = openGuide) { Text("Làm ngay") }
                    }
                }
                UpdateCard()
                OpenGates(vm)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Figure(DamIcons.Bolt, "${rememberCounting(dam.energyToday)}", "kWh hôm nay", Tokens.Power, Modifier.weight(1f))
                    Figure(DamIcons.Dam, "${dam.streak}", "ngày giữ đập", Tokens.Accent, Modifier.weight(1f))
                    Figure(DamIcons.Wall, "${today.exits}/${today.warnings}", "lần quay đầu", Tokens.StoneLight, Modifier.weight(1f))
                }
                if (studying && today.study.endsAt != null) {
                    FocusRunning(today.study.label, today.study.endsAt!!, dam.studyStartedAt, openFocus)
                } else {
                    BigButton("Tập trung 25 phút") {
                        vm.startStudy(25, null)
                        openFocus()
                    }
                }
                val rank = rankOf(dam.totalEnergy)
                SectionCard(null, Modifier) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column {
                            Text(rank.rank.title, style = MaterialTheme.typography.titleMedium)
                            Muted(rank.next?.let { "Còn ${rank.missing} kWh nữa lên ${it.title}" } ?: "Cấp cao nhất. Cả vùng có điện nhờ bạn.")
                        }
                        TextButton(onClick = openBadges) { Text("Huy hiệu") }
                    }
                    LevelBar(rank.progress, color = Tokens.Power)
                }
            }
        }
    }
}

@Composable
private fun GuardChip(text: String, on: Boolean) {
    Row(
        Modifier.clip(RoundedCornerShape(20.dp)).background(Color(0xB307141B)).padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(if (on) Tokens.Accent else Tokens.Danger))
        Text(text, style = MaterialTheme.typography.labelMedium)
    }
}

@Composable
private fun Figure(icon: ImageVector, value: String, label: String, tint: Color, modifier: Modifier) {
    Column(
        modifier.clip(RoundedCornerShape(20.dp)).background(Tokens.Surface).padding(horizontal = 14.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(22.dp))
        Text(value, style = MaterialTheme.typography.headlineSmall)
        Text(label, style = MaterialTheme.typography.labelMedium, color = Tokens.TextMuted)
    }
}

/** Apps the user let through and that still have time left. */
@Composable
private fun OpenGates(vm: MainViewModel) {
    val context = LocalContext.current
    val repo = (context.applicationContext as DopaDamApp).repository
    var windows by remember { mutableStateOf<List<AllowWindowEntity>>(emptyList()) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            now = System.currentTimeMillis()
            windows = repo.allowWindows().filter { it.expiresAt > now }
            delay(1000)
        }
    }
    if (windows.isEmpty()) return
    SectionCard("Cửa xả đang mở", color = Tokens.AccentSoft) {
        for (w in windows) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(InstalledApps.label(context, w.obj), modifier = Modifier.weight(1f))
                Text(countdownText(w.expiresAt - now), style = MaterialTheme.typography.titleMedium, color = Tokens.Accent)
                TextButton(onClick = { vm.closeGate(w.obj) }) { Text("Đóng") }
            }
        }
    }
}

@Composable
private fun FocusRunning(label: String?, endsAt: Long, startedAt: Long?, open: () -> Unit) {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            now = System.currentTimeMillis()
            delay(1000)
        }
    }
    val total = endsAt - (startedAt ?: (endsAt - 25 * 60_000L))
    SectionCard(null, color = Tokens.AccentSoft) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            TurbineDial(1f - (endsAt - now).toFloat() / total.coerceAtLeast(1), 0.6f, Modifier.size(72.dp))
            Column(Modifier.weight(1f)) {
                Text(countdownText(endsAt - now), style = MaterialTheme.typography.headlineSmall)
                Muted(label ?: "Đang tập trung")
            }
            OutlinedButton(onClick = open) { Text("Xem") }
        }
    }
}

/** A newer release is published: the user downloads it and installs it over this one. */
@Composable
fun UpdateCard() {
    val context = LocalContext.current
    val prefs = (context.applicationContext as DopaDamApp).repository.prefs
    val config by RemoteConfigStore.config.collectAsStateWithLifecycle()
    var dismissed by remember { mutableLongStateOf(prefs.getLong("updateDismissed")) }
    val latest = config ?: return
    if (!showUpdate(latest.latestCode, latest.latestUrl, BuildConfig.VERSION_CODE, dismissed)) return
    SectionCard("Có bản mới ${latest.latestName}") {
        Muted("Tải về rồi cài đè lên, dữ liệu vẫn còn.")
        Row(horizontalArrangement = Arrangement.spacedBy(Tokens.SpaceSm)) {
            Button(onClick = {
                try {
                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(latest.latestUrl)))
                } catch (e: ActivityNotFoundException) {
                    Toast.makeText(context, "Không tìm thấy trình duyệt để tải.", Toast.LENGTH_LONG).show()
                }
            }) { Text("Tải bản mới") }
            TextButton(onClick = {
                dismissed = latest.latestCode.toLong()
                prefs.putLong("updateDismissed", dismissed)
            }) { Text("Để sau") }
        }
    }
}
