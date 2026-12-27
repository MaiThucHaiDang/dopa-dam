// Sign-in (Google through the browser, or email + password) and sync status, part of Settings.
package com.dang.dopadam.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.sync.DeviceRow
import com.dang.dopadam.sync.SyncManager
import com.dang.dopadam.ui.theme.Tokens
import kotlinx.coroutines.launch

private val PLATFORM = mapOf("android" to "Điện thoại Android", "windows" to "Máy tính Windows", "linux" to "Máy tính Linux", "extension" to "Extension")

private fun ago(at: Long): String {
    val minutes = (System.currentTimeMillis() - at) / 60_000
    return when {
        minutes < 1 -> "vừa xong"
        minutes < 60 -> "$minutes phút trước"
        minutes < 48 * 60 -> "${minutes / 60} giờ trước"
        else -> "${minutes / 1440} ngày trước"
    }
}

/** Opens Google sign-in in the browser; it comes back through dopadam://auth-callback. */
private fun googleSignIn(context: Context, sync: SyncManager): String? {
    val url = sync.googleSignInUrl() ?: return "Chưa cấu hình server đồng bộ."
    return try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        null
    } catch (e: ActivityNotFoundException) {
        "Không tìm thấy trình duyệt để đăng nhập."
    }
}

@Composable
fun AccountSection(vm: MainViewModel) {
    val context = LocalContext.current
    val sync = (context.applicationContext as DopaDamApp).sync
    val state by sync.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var message by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var showPassword by remember { mutableStateOf(false) }
    var devices by remember { mutableStateOf<List<DeviceRow>>(emptyList()) }

    LaunchedEffect(state.signedIn, state.lastSync) {
        devices = if (state.signedIn) sync.devices() else emptyList()
    }

    fun run(block: suspend () -> String?) {
        scope.launch {
            busy = true
            message = block()
            busy = false
        }
    }

    SectionCard("Tài khoản và đồng bộ") {
        when {
            !state.configured -> {
                Muted(
                    "Đăng nhập chưa mở. Khi máy chủ sẵn sàng, mục này tự hiện, không cần cài lại app. " +
                        "Từ giờ đến lúc đó DopaDam vẫn chạy đầy đủ trên điện thoại.",
                )
                TextButton(onClick = { run { sync.refreshConfig(maxAgeMs = 0); null } }, enabled = !busy) { Text("Kiểm tra lại") }
            }
            state.signedIn -> {
                Text("Đã đăng nhập: ${state.email ?: "tài khoản Google"}")
                Muted(
                    when {
                        state.syncing -> "Đang đồng bộ…"
                        state.lastSync != null -> "Đồng bộ lần cuối ${ago(state.lastSync!!)}"
                        else -> "Chưa đồng bộ lần nào"
                    },
                )
                for (d in devices) {
                    Muted("${PLATFORM[d.platform] ?: d.platform} · ${d.name} · ${if (d.thisDevice) "máy này" else "lần cuối ${ago(d.lastSeen)}"}")
                }
                Row(horizontalArrangement = Arrangement.spacedBy(Tokens.SpaceSm)) {
                    OutlinedButton(onClick = { run { sync.syncNow() ?: "Đã đồng bộ." } }, enabled = !busy && !state.syncing) { Text("Đồng bộ ngay") }
                    TextButton(onClick = { scope.launch { sync.signOut() } }) { Text("Đăng xuất") }
                }
                TextButton(onClick = { vm.deleteServerData() }) { Text("Xóa dữ liệu trên server") }
                TextButton(onClick = { vm.deleteAccount() }) { Text("Xóa tài khoản") }
            }
            else -> {
                Muted("Đăng nhập để dùng chung tag, Chế độ Học và bộ đếm với máy tính. Không đăng nhập thì mọi dữ liệu chỉ nằm trên điện thoại.")
                Muted("Mỗi tài khoản chỉ thấy dữ liệu của chính mình.")
                if (state.google) {
                    Button(onClick = { message = googleSignIn(context, sync) }, enabled = !busy) { Text("Đăng nhập bằng Google") }
                }
                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("Email") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("Mật khẩu (ít nhất 6 ký tự)") },
                    singleLine = true,
                    visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { if (!busy) run { sync.signIn(email, password) } }),
                    trailingIcon = { TextButton(onClick = { showPassword = !showPassword }) { Text(if (showPassword) "Ẩn" else "Hiện") } },
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(Tokens.SpaceSm)) {
                    OutlinedButton(onClick = { run { sync.signIn(email, password) } }, enabled = !busy) { Text("Đăng nhập") }
                    TextButton(onClick = {
                        run {
                            when (val r = sync.signUp(email, password)) {
                                "confirm-email" -> "Đã tạo tài khoản. Mở email xác nhận rồi bấm Đăng nhập."
                                "signed-in" -> null
                                else -> r.removePrefix("!")
                            }
                        }
                    }, enabled = !busy) { Text("Tạo tài khoản") }
                }
                TextButton(onClick = { run { sync.resetPassword(email) } }, enabled = !busy) { Text("Quên mật khẩu?") }
            }
        }
        (message ?: state.lastError)?.let { Text(it, color = Tokens.Accent) }
    }
}
