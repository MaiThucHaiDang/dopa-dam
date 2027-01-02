package com.dang.dopadam.ui

import androidx.compose.ui.unit.dp
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.heightIn
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.logic.PhoneBrand
import com.dang.dopadam.logic.brandSteps
import com.dang.dopadam.logic.detectBrand
import com.dang.dopadam.service.Permissions
import com.dang.dopadam.service.UsageGuardService
import com.dang.dopadam.ui.theme.Tokens

fun Context.tryStart(vararg intents: Intent): Boolean {
    for (intent in intents) {
        try {
            startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return true
        } catch (e: ActivityNotFoundException) {
            continue
        } catch (e: SecurityException) {
            continue
        }
    }
    return false
}

@Composable
private fun CheckRow(title: String, ok: Boolean, detail: String, fix: (() -> Unit)?) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Tokens.SpaceXs)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(title, modifier = Modifier.weight(1f))
            Text(if (ok) "Đạt" else "Thiếu", color = if (ok) Tokens.Accent else Tokens.Text)
        }
        Muted(detail)
        if (!ok && fix != null) OutlinedButton(onClick = fix) { Text("Sửa") }
    }
}

@Composable
private fun ManualStep(key: String, title: String, detail: String, open: (() -> Unit)?) {
    val prefs = (LocalContext.current.applicationContext as DopaDamApp).repository.prefs
    var done by remember { mutableStateOf(prefs.manualStepDone(key)) }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Tokens.SpaceXs)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(done, role = Role.Checkbox) {
                done = it
                prefs.setManualStepDone(key, it)
            },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Tokens.SpaceSm),
        ) {
            Checkbox(checked = done, onCheckedChange = null)
            Text(title, modifier = Modifier.weight(1f))
        }
        Muted(detail)
        if (open != null) OutlinedButton(onClick = open) { Text("Mở cài đặt") }
    }
}

/** The steps that only exist on this phone maker's system; nothing for other makers. */
@Composable
private fun BrandCard(context: Context) {
    val brand = detectBrand(Build.MANUFACTURER, Build.BRAND)
    if (brand == PhoneBrand.OTHER) return
    SectionCard("Các bước riêng cho ${brand.label} (máy của bạn)") {
        Muted(
            if (brand == PhoneBrand.XIAOMI) {
                "HyperOS và MIUI hay tắt app chạy nền, khi đó DopaDam ngừng canh. Làm đủ ba bước rồi đánh dấu."
            } else {
                "Máy hay tắt app chạy nền, khi đó DopaDam ngừng canh. Làm đủ các bước rồi đánh dấu."
            },
        )
        for (step in brandSteps(brand)) {
            val open: (() -> Unit)? = when {
                step.key.endsWith("-lock") -> null
                step.key == "xiaomi-autostart" -> ({ context.tryStart(Permissions.xiaomiAutostart(), Permissions.appDetails(context)) })
                else -> ({ context.tryStart(Permissions.appDetails(context)) })
            }
            ManualStep(step.key, step.title, step.detail, open)
        }
        if (brand != PhoneBrand.XIAOMI) Muted("Tên mục có thể hơi khác tùy phiên bản máy.")
    }
}

const val BY_USAGE_TITLE = "Canh không cần Trợ năng"
const val BY_USAGE_DETAIL = "Dành cho máy có app ngân hàng báo lỗi vì quyền Trợ năng, như MB Bank. Đổi lại, đập rơi chậm hơn một chút và không canh được trang web trong trình duyệt."

/** The two permissions that take the place of accessibility. */
@Composable
private fun UsageRows(context: Context, resumes: Int) {
    CheckRow(
        "Truy cập dữ liệu sử dụng",
        remember(resumes) { Permissions.usageAllowed(context) },
        "Chọn DopaDam trong danh sách rồi bật. Chỉ để biết app nào vừa mở.",
    ) { context.tryStart(Permissions.usageSettings()) }
    CheckRow(
        "Hiển thị trên ứng dụng khác",
        remember(resumes) { Permissions.overlayAllowed(context) },
        "Để con đập rơi xuống trước app giải trí.",
    ) { context.tryStart(Permissions.overlaySettings(context), Permissions.appDetails(context)) }
}

/** FR13 and spec section 7: permission checklist, the phone maker's steps and how the app works. */
@Composable
fun GuideScreen(openSites: () -> Unit, onBack: () -> Unit) {
    val context = LocalContext.current
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    val accessibility = remember(resumes) { Permissions.accessibilityEnabled(context) }
    val webGuard = remember(resumes) { Permissions.webGuardEnabled(context) }
    val notifications = remember(resumes) { Permissions.notificationsAllowed(context) }
    val battery = remember(resumes) { Permissions.batteryUnrestricted(context) }
    val coverRefused = remember(resumes) { (context.applicationContext as DopaDamApp).repository.prefs.coverRefused }
    val askNotifications = rememberNotificationAsk { resumes++ }

    var byUsage by remember { mutableStateOf(Permissions.byUsage(context)) }

    SubPage("Quyền và hướng dẫn", onBack) {
        SectionCard("Cách canh app") {
            SwitchRow(BY_USAGE_TITLE, BY_USAGE_DETAIL, byUsage) {
                byUsage = it
                UsageGuardService.choose(context, it)
                resumes++
            }
            if (!byUsage && !accessibility) Muted("Đang dùng Trợ năng: bật quyền ở mục bên dưới.")
        }
        SectionCard("Kiểm tra tình trạng") {
            if (byUsage) UsageRows(context, resumes) else CheckRow(
                "Quyền Trợ năng",
                accessibility,
                "Cài đặt → Trợ năng → Ứng dụng đã tải xuống → DopaDam bảo vệ → Bật. DopaDam chỉ biết app nào vừa mở, không đọc nội dung màn hình.",
            ) { context.tryStart(Permissions.accessibilitySettings()) }
            CheckRow("Thông báo", notifications, "Để có đồng hồ đếm ngược, báo hết giờ nghỉ và báo khi DopaDam ngừng canh.") {
                askNotifications()
            }
            CheckRow("Chạy nền không giới hạn pin", battery, "Để hệ thống không tắt DopaDam khi tiết kiệm pin.") {
                context.tryStart(Permissions.batteryExemption(context), Permissions.appDetails(context))
            }
            if (coverRefused) {
                CheckRow(
                    "Mở cửa sổ khi chạy nền",
                    false,
                    "Máy không cho DopaDam tự mở màn hình của nó, nên video bên dưới có thể vẫn chạy. Trong quyền của DopaDam, bật \"Hiển thị cửa sổ bật lên khi chạy nền\".",
                ) { context.tryStart(Permissions.xiaomiAppPermissions(context), Permissions.appDetails(context)) }
            }
            if (!byUsage) CheckRow(
                "Chặn web trong trình duyệt (không bắt buộc)",
                webGuard,
                "Để mở YouTube hay Facebook bằng Chrome cũng bị hỏi. Chỉ đọc thanh địa chỉ của trình duyệt.",
                openSites,
            )
        }

        if (Permissions.mayNeedRestrictedSettings()) {
            SectionCard(if (byUsage) "Nếu không bật được quyền" else "Nếu không bật được Trợ năng") {
                Muted(
                    "Android đời mới chặn một số quyền với app cài ngoài cửa hàng. Mở Thông tin ứng dụng → bấm menu ba chấm ở góc trên → " +
                        "\"Cho phép cài đặt hạn chế\" (Allow restricted settings), rồi quay lại bật.",
                )
                OutlinedButton(onClick = { context.tryStart(Permissions.appDetails(context)) }) { Text("Mở Thông tin ứng dụng") }
            }
        }

        BrandCard(context)

        SectionCard("App hoạt động thế nào") {
            Muted(
                "Mở app gắn tag Giải trí hoặc Game thì hiện câu hỏi \"Bạn mở … để làm gì?\". Thoát luôn bấm được ngay (nút quay lại cũng là Thoát). " +
                    "Nút Vào khóa vài giây: 5 giây lần đầu trong giờ, 10 giây lần thứ 2–3, 20 giây từ lần thứ 4, và 30 giây khi đang học. Dùng hết ngân sách giải trí thì không vào được nữa, tới 4 giờ sáng.",
            )
            Muted("Chọn Vào thì được dùng app trong 5, 15 hoặc 30 phút (đang học: 5 hoặc 10). Còn 10, 5 và 1 phút có con đập nhỏ thả xuống nhắc, 10 giây cuối đập nứt dần, hết giờ thì vỡ và đưa bạn ra.")
            Muted("Game có độ trễ: cảnh báo chỉ hiện sau khi game đã mở đủ số giây cài đặt, để không bị màn hình tải của game che mất.")
            Muted("\"Làm việc khác\" chọn nhảy dây, hít đất hoặc đọc sách trong 2–10 phút, hết giờ có thông báo nhắc quay lại việc đang làm.")
            Muted("Giảm bảo vệ (bỏ tag Giải trí, giảm thời gian khóa, tắt bảo vệ…) phải chờ 60 giây rồi gõ \"tôi chọn giảm bảo vệ\".")
        }

        SectionCard("Chế độ Học") {
            Muted(
                "Bật tay 25, 50 hoặc 90 phút kèm nhãn, hoặc đặt khung giờ cố định theo tuần (ví dụ T2–T6, 19:30–22:00). " +
                    "Trong giờ học, nút Vào khóa 30 giây, chỉ cho vào 5 hoặc 10 phút, và tag cùng các cài đặt bị khóa.",
            )
            Muted(
                "Kết thúc sớm, xóa hoặc rút ngắn khung giờ, hay bỏ qua hôm nay đều phải qua bước chờ 60 giây. " +
                    "Đã đăng nhập thì bật ở điện thoại hay máy tính, thiết bị còn lại cũng vào giờ học trong khoảng một phút.",
            )
        }

        SectionCard("Đọc trang Thống kê") {
            Muted(
                "\"Số giây trung bình đến lúc bấm Thoát\" là chỉ số chính: con số giảm dần nghĩa là bạn dừng lại nhanh hơn. " +
                    "Biểu đồ lần bị chặn cho thấy tỉ lệ Thoát so với Vào; biểu đồ thời gian theo tag có đường gạch là ngân sách giải trí mỗi ngày.",
            )
        }
    }
}
