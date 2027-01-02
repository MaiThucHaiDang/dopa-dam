package com.dang.dopadam.service

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.graphics.drawable.Drawable
import android.os.Build
import android.view.inputmethod.InputMethodManager

data class InstalledApp(val pkg: String, val label: String, val isGame: Boolean)

object InstalledApps {
    /**
     * The system's "Allow … to …?" dialogs. An app often asks right after it opens, under the warning: that is
     * not leaving the app, and coming back from the dialog is not opening it again.
     */
    val PERMISSION_DIALOGS = setOf(
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.samsung.android.permissioncontroller",
        "com.android.packageinstaller",
        "com.google.android.packageinstaller",
        "com.lbe.security.miui", // Xiaomi
    )

    private fun query(pm: PackageManager, intent: Intent): List<ResolveInfo> =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(intent, 0)
        }

    private fun isGame(info: ApplicationInfo): Boolean =
        info.category == ApplicationInfo.CATEGORY_GAME ||
            @Suppress("DEPRECATION") (info.flags and ApplicationInfo.FLAG_IS_GAME != 0)

    /** Apps the user can open from the launcher, except DopaDam itself. */
    fun launcherApps(context: Context): List<InstalledApp> {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return query(pm, intent)
            .map { it.activityInfo.applicationInfo }
            .distinctBy { it.packageName }
            .filter { it.packageName != context.packageName }
            .map { InstalledApp(it.packageName, pm.getApplicationLabel(it).toString(), isGame(it)) }
            .sortedBy { it.label.lowercase() }
    }

    fun isLauncherApp(context: Context, pkg: String): Boolean {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(pkg)
        return query(context.packageManager, intent).isNotEmpty()
    }

    /** What a tap on the icon of [pkg] does: an app that is still open comes back as it was left. */
    fun reopen(context: Context, pkg: String): Intent? = context.packageManager.getLaunchIntentForPackage(pkg)?.component?.let {
        Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(it)
            .addFlags(CoverActivity.QUIETLY or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
    }

    /** A screen of [pkg], as opposed to a bubble or a dialog it draws over other apps. */
    fun isActivity(context: Context, pkg: String, className: String): Boolean =
        runCatching { context.packageManager.getActivityInfo(ComponentName(pkg, className), 0) }.isSuccess

    fun label(context: Context, pkg: String): String = try {
        val pm = context.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
    } catch (e: PackageManager.NameNotFoundException) {
        pkg
    }

    fun icon(context: Context, pkg: String): Drawable? = try {
        context.packageManager.getApplicationIcon(pkg)
    } catch (e: PackageManager.NameNotFoundException) {
        null
    }

    fun homePackages(context: Context): Set<String> {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        return query(context.packageManager, intent).map { it.activityInfo.packageName }.toSet()
    }

    fun keyboardPackages(context: Context): Set<String> =
        context.getSystemService(InputMethodManager::class.java)?.enabledInputMethodList?.map { it.packageName }?.toSet()
            ?: emptySet()
}
