package com.dang.dopadam.ui

import android.content.ActivityNotFoundException
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dang.dopadam.core.normalizeDomainInput
import com.dang.dopadam.logic.COMMON_SITES
import com.dang.dopadam.logic.groupSites
import com.dang.dopadam.service.Permissions
import com.dang.dopadam.ui.theme.Tokens

/** Websites in the phone's browsers: the optional permission and the list of sites to warn about. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SitesScreen(vm: MainViewModel) {
    val context = LocalContext.current
    val sites by vm.sites.collectAsStateWithLifecycle()
    var resumes by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { resumes++ }
    val enabled = remember(resumes) { Permissions.webGuardEnabled(context) }
    var typing by rememberSaveable { mutableStateOf(false) }
    var input by rememberSaveable { mutableStateOf("") }
    var invalid by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) { vm.applyDefaultSites() }

    Column(
        Modifier
            .verticalScroll(rememberScrollState())
            .padding(Tokens.SpaceMd),
        verticalArrangement = Arrangement.spacedBy(Tokens.SpaceMd),
    ) {
        Text("Trang web trong trình duyệt", style = MaterialTheme.typography.headlineSmall)

        SectionCard("Chặn trang web") {
            Muted("Mở trang giải trí trong Chrome hoặc trình duyệt khác thì cũng hiện câu hỏi như khi mở app.")
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Quyền \"DopaDam chặn web\"")
                Text(if (enabled) "Đạt" else "Thiếu", color = if (enabled) Tokens.Accent else Tokens.Text)
            }
            Muted("Không bắt buộc. Quyền này chỉ đọc thanh địa chỉ của trình duyệt, không đọc nội dung trang.")
            Muted("Cài đặt → Trợ năng → Ứng dụng đã tải xuống → DopaDam chặn web → Bật")
            OutlinedButton(onClick = {
                try {
                    context.startActivity(Permissions.accessibilitySettings().addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (e: ActivityNotFoundException) {
                    // The path above still says where to go.
                }
            }) { Text("Mở cài đặt Trợ năng") }
        }

        val groups = groupSites(sites.map { it.pattern })
        SectionCard("Trang đang chặn (${groups.size})") {
            for (site in groups) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(site.name)
                        if (site.domains != listOf(site.name)) Muted(site.domains.joinToString(", "))
                    }
                    TextButton(onClick = { vm.removeSite(site.name, site.domains) }) { Text("Gỡ") }
                }
                HorizontalDivider(color = Tokens.Border)
            }
        }

        SectionCard("Thêm trang") {
            val guarded = sites.map { it.pattern }.toSet()
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Tokens.SpaceSm)) {
                for (site in COMMON_SITES.filter { s -> s.domains.none { it in guarded } }) {
                    OutlinedButton(onClick = { vm.addSite(site.name, site.domains) }) { Text("+ ${site.name}") }
                }
            }
            if (!typing) {
                TextButton(onClick = { typing = true }) { Text("Trang khác…") }
            } else {
                OutlinedTextField(
                    value = input,
                    onValueChange = {
                        input = it
                        invalid = false
                    },
                    placeholder = { Text("reddit.com") },
                    singleLine = true,
                    isError = invalid,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (invalid) Muted("Địa chỉ trang không hợp lệ, ví dụ reddit.com.")
                Button(onClick = {
                    val pattern = normalizeDomainInput(input)
                    if (pattern == null) {
                        invalid = true
                    } else {
                        vm.addSite(pattern, listOf(pattern))
                        input = ""
                    }
                }) { Text("Thêm trang") }
            }
        }

        Muted("Trang có thể bắt đầu tải một lúc rồi câu hỏi mới hiện. Lượt cho vào trên máy tính không được tính ở điện thoại.")
    }
}
