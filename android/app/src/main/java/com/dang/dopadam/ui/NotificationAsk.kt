package com.dang.dopadam.ui

import android.Manifest
import android.app.Activity
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import com.dang.dopadam.service.Permissions

/**
 * Asks for notifications. After two refusals Android no longer shows its question, and the button would do nothing: then
 * it opens the settings instead.
 */
@Composable
fun rememberNotificationAsk(onAnswer: () -> Unit): () -> Unit {
    val context = LocalContext.current
    val explains = { (context as? Activity)?.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) == true }
    val before = remember { mutableStateOf(false) }
    val startedAt = remember { mutableStateOf(0L) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        // Answered faster than anyone can read: no question was shown.
        val silent = System.nanoTime() - startedAt.value < 400_000_000
        if (!granted && silent && !before.value && !explains()) context.tryStart(Permissions.notificationSettings(context))
        onAnswer()
    }
    return {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            before.value = explains()
            startedAt.value = System.nanoTime()
            launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            context.tryStart(Permissions.notificationSettings(context))
        }
    }
}
