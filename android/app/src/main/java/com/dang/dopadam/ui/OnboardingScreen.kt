// First start: what the dam is, what it guards, how much water a day, and the permissions it needs.
package com.dang.dopadam.ui

import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.animation.core.tween
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.core.Tag
import com.dang.dopadam.data.Repository
import com.dang.dopadam.service.Permissions
import com.dang.dopadam.service.UsageGuardService
import com.dang.dopadam.ui.dam.DamScene
import com.dang.dopadam.ui.dam.Mood
import com.dang.dopadam.ui.theme.Tokens

private const val STEPS = 4

@Composable
fun OnboardingScreen(vm: MainViewModel, onDone: () -> Unit) {
    val prefs = (LocalContext.current.applicationContext as DopaDamApp).repository.prefs
    val settings by vm.settings.collectAsStateWithLifecycle()
    var step by rememberSaveable { mutableIntStateOf(0) }
    var budget by rememberSaveable { mutableIntStateOf(90) }
    fun finish() {
        prefs.onboarded = true
        onDone()
    }
    BackHandler(step > 0) { step-- }
    Box(Modifier.fillMaxSize().background(Tokens.Bg)) {
        AnimatedContent(
            step,
            transitionSpec = {
                val dir = if (targetState > initialState) 1 else -1
                (slideInHorizontally(tween(300, easing = EaseOut)) { it / 8 * dir } + fadeIn(tween(200, delayMillis = 40))) togetherWith (slideOutHorizontally(tween(300, easing = EaseOut)) { -it / 8 * dir } + fadeOut(tween(120)))
            },
            label = "step",
        ) { s ->
            when (s) {
                0 -> Column(Modifier.fillMaxSize()) {
                    // With large text the words need the room more than the picture.
                    val large = LocalDensity.current.fontScale > 1.3f
                    DamScene(0.55f, 0.7f, true, Mood.STERN, Modifier.fillMaxWidth().then(if (large) Modifier.height(150.dp) else Modifier.weight(1f)))
                    Column((if (large) Modifier.weight(1f).verticalScroll(rememberScrollState()) else Modifier).padding(horizontal = 24.dp).padding(top = 20.dp, bottom = 196.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Xây đập chắn dòng dopamine", style = MaterialTheme.typography.displaySmall)
                        Text(
                            "Mỗi lần bạn mở một app giải trí, một bức tường đá rơi xuống và Hải Ly hỏi: để làm gì? Quay đầu thì được điện. Vẫn vào thì đập mở đúng số phút bạn chọn.",
                            color = Tokens.TextMuted, style = MaterialTheme.typography.bodyLarge,
                        )
                    }
                }
                1 -> Step("Canh những app nào?", "Đã chọn sẵn những app hay hút nước nhất. Sửa lúc nào cũng được.", scroll = false) { AppPicker(vm) }
                2 -> Step("Mỗi ngày bao nhiêu nước?", "Tổng số phút giải trí bạn cho phép mình. Dùng hết thì không vào được nữa, tới 4 giờ sáng hôm sau.") {
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                        DamScene(budget / 180f, 0.5f, false, if (budget > 150) Mood.PANIC else Mood.STERN, Modifier.fillMaxWidth().height(230.dp))
                        Text("$budget phút", style = MaterialTheme.typography.displayMedium, modifier = Modifier.padding(top = 16.dp))
                        Slider(value = budget.toFloat(), onValueChange = { budget = (it / 15).toInt() * 15 }, valueRange = 15f..180f)
                        Text(
                            when {
                                budget <= 45 -> "Quyết tâm đấy. Hải Ly nể."
                                budget <= 105 -> "Vừa đủ thở. Đa số bắt đầu ở đây."
                                else -> "Hơi nhiều, nhưng có vạch vẫn hơn không."
                            },
                            color = Tokens.TextMuted, textAlign = TextAlign.Center,
                        )
                    }
                }
                else -> Step("Mời người gác vào vị trí", "Thiếu quyền canh app thì tường không rơi được. Hai bước cuối giữ cho máy không tự tắt DopaDam.") { PermissionSteps() }
            }
        }
        Column(Modifier.align(Alignment.BottomCenter).background(Tokens.Bg).windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)).padding(horizontal = 24.dp, vertical = 14.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(horizontalArrangement = Arrangement.spacedBy(3.dp), modifier = Modifier.padding(bottom = 12.dp)) {
                for (i in 0 until STEPS) {
                    // Courses of the wall going up.
                    Box(Modifier.height(10.dp).width(30.dp).background(if (i <= step) Tokens.StoneLight else Tokens.StoneDark))
                }
            }
            BigButton(if (step == STEPS - 1) "Vào nhà máy" else "Tiếp tục") {
                if (step == 2 && settings.budgetMinutes != budget) vm.setFirstBudget(budget)
                if (step == STEPS - 1) finish() else step++
            }
            TextButton(onClick = ::finish) { Text("Bỏ qua", color = Tokens.TextMuted) }
        }
    }
}

@Composable
private fun Step(title: String, detail: String, scroll: Boolean = true, content: @Composable ColumnScope.() -> Unit) {
    val base = Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal = 24.dp).padding(top = 26.dp, bottom = 164.dp)
    Column(if (scroll) base.verticalScroll(rememberScrollState()) else base, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(title, style = MaterialTheme.typography.displaySmall)
        Text(detail, color = Tokens.TextMuted, style = MaterialTheme.typography.bodyMedium)
        content()
    }
}

/** Likely apps first; a tick guards the app at once, taking it off needs no confirmation this early. */
@Composable
private fun AppPicker(vm: MainViewModel) {
    val apps by vm.apps.collectAsStateWithLifecycle()
    val rules by vm.rules.collectAsStateWithLifecycle()
    val list = apps
    if (list == null) {
        Muted("Đang tìm app trên máy…")
        return
    }
    val sorted = remember(list) { list.sortedByDescending { (if (it.pkg in Repository.KNOWN_ENTERTAINMENT) 2 else 0) + (if (it.isGame) 1 else 0) } }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        items(sorted, key = { it.pkg }) { app ->
            val on = Tag.fromId(rules[app.pkg]?.tag)?.blocked == true
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(on, role = Role.Checkbox) { vm.pickFirst(app, it) },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                AppIcon(app.pkg)
                Text(app.label, modifier = Modifier.weight(1f))
                Checkbox(checked = on, onCheckedChange = null)
            }
        }
    }
}

@Composable
private fun PermissionSteps() {
    val context = LocalContext.current
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    val ask = rememberNotificationAsk { resumes++ }
    var tried by remember { mutableStateOf(false) }
    var byUsage by remember { mutableStateOf(Permissions.byUsage(context)) }
    SwitchRow(BY_USAGE_TITLE, BY_USAGE_DETAIL, byUsage) {
        byUsage = it
        UsageGuardService.choose(context, it)
        resumes++
    }
    val accessibility = remember(resumes) { Permissions.guardAllowed(context) }
    val usage = remember(resumes) { Permissions.usageAllowed(context) }
    val overlay = remember(resumes) { Permissions.overlayAllowed(context) }
    if (byUsage) {
        PermissionStep(1, "Truy cập dữ liệu sử dụng", "Chọn DopaDam rồi bật. Chỉ để biết app nào vừa mở.", usage) {
            tried = true
            context.tryStart(Permissions.usageSettings())
        }
        PermissionStep(2, "Hiển thị trên ứng dụng khác", "Để con đập rơi xuống trước app giải trí.", overlay) {
            tried = true
            context.tryStart(Permissions.overlaySettings(context), Permissions.appDetails(context))
        }
    } else PermissionStep(1, "Trợ năng", "Ứng dụng đã tải xuống → DopaDam bảo vệ → Bật. Chỉ để biết app nào vừa mở, không đọc màn hình.", accessibility) {
        tried = true
        context.tryStart(Permissions.accessibilitySettings())
    }
    if (tried && !accessibility && Permissions.mayNeedRestrictedSettings()) {
        SectionCard(null, color = Tokens.PowerSoft) {
            Text("Công tắc bị mờ? Mở Thông tin ứng dụng → ba chấm ở góc trên → Cho phép cài đặt hạn chế, rồi thử lại.", style = MaterialTheme.typography.bodyMedium)
            OutlinedButton(onClick = { context.tryStart(Permissions.appDetails(context)) }) { Text("Mở Thông tin ứng dụng") }
        }
    }
    PermissionStep(if (byUsage) 3 else 2, "Thông báo", "Đồng hồ đếm ngược trên thanh thông báo.", remember(resumes) { Permissions.notificationsAllowed(context) }) {
        ask()
    }
    PermissionStep(if (byUsage) 4 else 3, "Pin không giới hạn", "Để máy không cho người gác nghỉ việc.", remember(resumes) { Permissions.batteryUnrestricted(context) }) {
        context.tryStart(Permissions.batteryExemption(context), Permissions.appDetails(context))
    }
}

@Composable
private fun PermissionStep(number: Int, title: String, detail: String, ok: Boolean, fix: () -> Unit) {
    SectionCard(null) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(Modifier.width(26.dp)) {
                Text(if (ok) "✓" else "$number", color = if (ok) Tokens.Accent else Tokens.Text, style = MaterialTheme.typography.headlineSmall)
            }
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleSmall)
                Muted(detail)
            }
            if (!ok) OutlinedButton(onClick = fix) { Text("Bật") }
        }
    }
}
