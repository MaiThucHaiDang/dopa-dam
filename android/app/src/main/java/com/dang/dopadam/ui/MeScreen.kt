// Tab "Tôi": a short menu; every setting lives on its own page.
package com.dang.dopadam.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dang.dopadam.BuildConfig
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.logic.Badge
import com.dang.dopadam.logic.badges
import com.dang.dopadam.logic.rankOf
import com.dang.dopadam.service.Permissions
import com.dang.dopadam.ui.dam.Beaver
import com.dang.dopadam.ui.dam.Mood
import com.dang.dopadam.ui.theme.Tokens

/** Where the menu leads. */
enum class MePage(val route: String) {
    BADGES("me/badges"), ACCOUNT("me/account"), FRICTION("me/friction"), EFFECTS("me/effects"), GUIDE("guide"), DATA("me/data"), ABOUT("me/about"),
}

@Composable
fun MeScreen(vm: MainViewModel, open: (MePage) -> Unit) {
    val context = LocalContext.current
    val app = context.applicationContext as DopaDamApp
    val account by app.sync.state.collectAsStateWithLifecycle()
    val dam by vm.dam.collectAsStateWithLifecycle()
    val settings by vm.settings.collectAsStateWithLifecycle()
    val protection by vm.protection.collectAsStateWithLifecycle()
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    val missing = remember(resumes) {
        listOf(Permissions.accessibilityEnabled(context), Permissions.notificationsAllowed(context), Permissions.batteryUnrestricted(context)).count { !it }
    }
    val rank = rankOf(dam.totalEnergy)
    TabPage("Tôi") {
        SectionCard(null) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Beaver(if (missing > 0) Mood.SLEEPY else Mood.HAPPY, Modifier.size(84.dp))
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(rank.rank.title, style = MaterialTheme.typography.titleLarge)
                    Muted("${dam.totalEnergy} kWh · giữ đập ${dam.streak} ngày")
                }
            }
        }
        SectionCard(null) {
            MenuRow(DamIcons.Medal, "Huy hiệu", "${earned(dam).count { it.earned }} / ${earned(dam).size} đã đạt") { open(MePage.BADGES) }
            MenuRow(DamIcons.Cloud, "Tài khoản và đồng bộ", when {
                account.signedIn -> account.email ?: "Đã đăng nhập bằng Google"
                account.configured -> "Chưa đăng nhập"
                else -> "Sắp mở"
            }) { open(MePage.ACCOUNT) }
        }
        SectionCard(null) {
            MenuRow(DamIcons.Sliders, "Mức cản trở", if (settings.budgetMinutes > 0) "Ngân sách ${settings.budgetMinutes} phút mỗi ngày" else "Chưa đặt ngân sách") { open(MePage.FRICTION) }
            MenuRow(DamIcons.Timer, "Đếm giờ và hiệu ứng", "Viên đếm giờ, mốc báo, rung, chuyển động") { open(MePage.EFFECTS) }
            MenuRow(DamIcons.Key, "Quyền và hướng dẫn", if (missing > 0) "Còn $missing bước cần làm" else "Đủ quyền", warn = missing > 0) { open(MePage.GUIDE) }
            MenuRow(DamIcons.Archive, "Bảo vệ và dữ liệu", if (protection) "Bảo vệ đang bật" else "Bảo vệ đang tắt", warn = !protection) { open(MePage.DATA) }
            MenuRow(DamIcons.Info, "Giới thiệu", "DopaDam ${BuildConfig.VERSION_NAME}") { open(MePage.ABOUT) }
        }
    }
}

private fun earned(dam: com.dang.dopadam.data.DamState) =
    badges(dam.totalEnergy, dam.streak, dam.bestStreak, dam.exits28, dam.alternatives28, dam.studyMinutes28)

@Composable
fun BadgesScreen(vm: MainViewModel, onBack: () -> Unit) {
    val dam by vm.dam.collectAsStateWithLifecycle()
    val rank = rankOf(dam.totalEnergy)
    SubPage("Huy hiệu", onBack) {
        SectionCard(rank.rank.title) {
            LevelBar(rank.progress, color = Tokens.Power)
            Muted(rank.next?.let { "${dam.totalEnergy} / ${it.from} kWh tới ${it.title}" } ?: "${dam.totalEnergy} kWh. Hết cấp để lên rồi.")
            Muted("Thoát được 1 kWh (tối đa 12 lần mỗi ngày), làm việc khác 2 kWh, học 25 phút 3 kWh.")
        }
        for (pair in earned(dam).sortedByDescending { it.earned }.chunked(2)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                for (b in pair) BadgeCard(b, Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun BadgeCard(b: Badge, modifier: Modifier) {
    SectionCard(null, modifier, color = if (b.earned) Tokens.PowerSoft else Tokens.Surface) {
        Box(Modifier.size(46.dp).clip(RoundedCornerShape(15.dp)).background(if (b.earned) Tokens.Power else Tokens.SurfaceRaised), contentAlignment = Alignment.Center) {
            Icon(DamIcons.Medal, contentDescription = null, tint = if (b.earned) Tokens.AccentText else Tokens.TextFaint, modifier = Modifier.size(26.dp))
        }
        Text(b.title, style = MaterialTheme.typography.titleSmall, minLines = 2)
        Text(b.detail, color = Tokens.TextMuted, style = MaterialTheme.typography.bodySmall, minLines = 2)
        if (b.earned) {
            Text("Đã đạt", color = Tokens.Power, style = MaterialTheme.typography.labelMedium)
        } else {
            LevelBar(b.have.toFloat() / b.need, color = Tokens.Power)
        }
    }
}

@Composable
fun AccountPage(onBack: () -> Unit, content: @Composable () -> Unit) = SubPage("Tài khoản và đồng bộ", onBack) { content() }

@Composable
fun EffectsScreen(onBack: () -> Unit) {
    val prefs = (LocalContext.current.applicationContext as DopaDamApp).repository.prefs
    var pill by remember { mutableStateOf(prefs.timerPill) }
    var milestones by remember { mutableStateOf(prefs.milestones) }
    var effects by remember { mutableStateOf(prefs.effects) }
    var haptics by remember { mutableStateOf(prefs.haptics) }
    SubPage("Đếm giờ và hiệu ứng", onBack) {
        SectionCard("Khi đập đang mở") {
            SwitchRow("Viên đếm giờ", "Nổi trên màn hình, kéo đi đâu cũng được. Chạm vào để đóng đập sớm.", pill) { pill = it; prefs.timerPill = it }
            HorizontalDivider(color = Tokens.Border)
            SwitchRow("Báo mốc 10, 5 và 1 phút", "Con đập nhỏ thả xuống nhắc bạn rồi tự rút.", milestones) { milestones = it; prefs.milestones = it }
        }
        SectionCard("Cảm giác") {
            SwitchRow("Chuyển động", "Nước chảy, tường rơi, vỡ đập. Tắt để tiết kiệm pin.", effects) { effects = it; prefs.effects = it }
            HorizontalDivider(color = Tokens.Border)
            SwitchRow("Rung", "Rung nhẹ khi đá chạm đất và khi đếm ngược.", haptics) { haptics = it; prefs.haptics = it }
        }
        Muted("Đồng hồ đếm ngược luôn có trong thanh thông báo khi đập đang mở.")
    }
}

@Composable
fun DataScreen(vm: MainViewModel, onBack: () -> Unit) {
    val protection by vm.protection.collectAsStateWithLifecycle()
    SubPage("Bảo vệ và dữ liệu", onBack) {
        SectionCard(null) {
            SwitchRow("Bảo vệ", if (protection) "Tường rơi khi bạn mở app giải trí." else "Đang tắt: mọi app mở thẳng.", protection, vm::setProtection)
        }
        SectionCard("Nhật ký") {
            Muted("Lưu tên app hoặc trang bị chặn, thời điểm và lựa chọn của bạn, trong 30 ngày. Không lưu nội dung màn hình.")
            OutlinedButton(onClick = vm::clearLog) { Text("Xóa nhật ký") }
        }
    }
}

@Composable
fun AboutScreen(onBack: () -> Unit) {
    SubPage("Giới thiệu", onBack) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Beaver(Mood.STERN, Modifier.size(150.dp))
            Text("DopaDam", style = MaterialTheme.typography.headlineMedium)
            Muted("Phiên bản ${BuildConfig.VERSION_NAME}")
        }
        SectionCard("Dopamine và Dam") {
            Text("Con đập không cấm sông chảy. Nó giữ nước lại, rồi xả đúng lúc, và lấy điện từ đó.")
            Text("DopaDam cũng vậy: không cấm bạn vào, chỉ dựng một bức tường đủ lâu để bạn kịp nghĩ.")
        }
        SectionCard("Người gác đập") { Text("Hải Ly, kỹ sư thủy lợi. Nghiêm khắc vì thương bạn, và vì đập này do nó xây.") }
        Muted("Phông chữ Be Vietnam Pro, giấy phép SIL OFL 1.1.")
    }
}
