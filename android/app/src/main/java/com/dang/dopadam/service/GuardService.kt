package com.dang.dopadam.service

import android.accessibilityservice.AccessibilityService
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Browser
import android.view.accessibility.AccessibilityEvent
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.core.Settings
import com.dang.dopadam.core.Tag
import com.dang.dopadam.core.effectiveDelay
import com.dang.dopadam.core.matchDomainRule
import com.dang.dopadam.data.AllowWindowEntity
import com.dang.dopadam.data.KIND_APP
import com.dang.dopadam.data.KIND_DOMAIN
import com.dang.dopadam.data.TagRuleEntity
import com.dang.dopadam.logic.ACTIVITIES
import com.dang.dopadam.logic.Decision
import com.dang.dopadam.logic.OpenTracker
import com.dang.dopadam.ui.warning.WarningActions
import com.dang.dopadam.ui.warning.WarningUiState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.lang.ref.WeakReference
import java.util.UUID
import kotlin.math.ceil

/**
 * Watches which app comes to the front (window-state events only, never screen content) and covers
 * entertainment apps with the warning overlay. Also counts time per tag for the daily budget.
 * Websites are covered the same way when the optional [WebGuardService] reports them ([onPage]).
 */
class GuardService : AccessibilityService() {
    private val repo get() = (application as DopaDamApp).repository
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val handler = Handler(Looper.getMainLooper())
    private val tracker = OpenTracker()

    private var ignored: Set<String> = emptySet()
    private var rules: Map<String, TagRuleEntity> = emptyMap()
    private var domainRules: List<TagRuleEntity> = emptyList()
    /** Browser package to the host its address bar last showed. */
    private val pages = HashMap<String, String?>()
    private var settings = Settings()
    private val windows = HashMap<String, AllowWindowEntity>()

    /** The package in front, and what that counts as (see [targetOf]). */
    private var foreground: String? = null
    private var current: Target? = null
    private var segmentStart = 0L
    private var lastFlush = 0L
    private var screenOn = true

    private var overlay: WarningOverlay? = null
    private var overlayObj: String? = null
    private var overlayEventId: String? = null
    private var focusRequest: AudioFocusRequest? = null
    private var justExited: String? = null
    private var justExitedUntil = 0L

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val now = System.currentTimeMillis()
            when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    flushUsage(now)
                    screenOn = false
                    overlayEventId?.let { id -> scope.launch { repo.autoExit(id, now) } }
                    dismissOverlay()
                }
                Intent.ACTION_SCREEN_ON -> {
                    screenOn = true
                    segmentStart = now
                }
                Intent.ACTION_USER_PRESENT -> evaluate(now)
                Intent.ACTION_PACKAGE_ADDED -> onPackageAdded(intent)
            }
        }
    }

    private val tick = object : Runnable {
        override fun run() {
            onTick(System.currentTimeMillis())
            handler.postDelayed(this, TICK_MS)
        }
    }

    override fun onServiceConnected() {
        instance = WeakReference(this)
        ignored = setOf("android", "com.android.systemui") + InstalledApps.PERMISSION_DIALOGS + InstalledApps.keyboardPackages(this)
        startGuardForeground()
        ContextCompat.registerReceiver(
            this,
            receiver,
            IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_USER_PRESENT)
            },
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
        ContextCompat.registerReceiver(
            this,
            receiver,
            IntentFilter(Intent.ACTION_PACKAGE_ADDED).apply { addDataScheme("package") },
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
        scope.launch {
            repo.observeRules().collect { list ->
                rules = list.filter { it.kind == KIND_APP }.associateBy { it.pattern }
                domainRules = list.filter { it.kind == KIND_DOMAIN }
                retarget(System.currentTimeMillis())
            }
        }
        scope.launch { repo.observeSettings().collect { settings = it } }
        scope.launch { repo.allowWindows().forEach { windows[it.obj] = it } }
        Notifier.cancelAccessibilityLost(this)
        handler.post(tick)
    }

    private fun startGuardForeground() {
        // Keeps the process in the foreground class so aggressive phones are less likely to kill it.
        try {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            } else {
                0
            }
            ServiceCompat.startForeground(this, Notifier.ID_GUARD, Notifier.guard(this), type)
        } catch (e: RuntimeException) {
            // The accessibility service keeps working without the foreground notification.
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = event.packageName?.toString() ?: return
        if (pkg in ignored) return
        // Our overlay window also produces events (when it appears and when it goes away): only
        // DopaDam's own screen counts as switching to DopaDam.
        if (pkg == packageName && event.className?.toString()?.endsWith(".MainActivity") != true) return
        val now = System.currentTimeMillis()
        // Right after Thoát the blocked app may still report itself while the home screen opens.
        if (pkg == justExited && now < justExitedUntil) return
        onForeground(pkg, now)
    }

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        flushUsage(System.currentTimeMillis())
        handler.removeCallbacksAndMessages(null)
        dismissOverlay()
        runCatching { unregisterReceiver(receiver) }
        scope.cancel()
        instance = null
        super.onDestroy()
    }

    private fun onForeground(pkg: String, now: Long) {
        if (pkg == foreground) return
        flushUsage(now)
        foreground = pkg
        segmentStart = now
        retarget(now)
    }

    /**
     * What a package in front counts as: the app itself, or the blocked site open in it (the object is
     * then the rule's pattern, the same name the computer uses). A blocked browser stays an app.
     */
    private fun targetOf(pkg: String): Target {
        val own = rules[pkg]
        if (isBlocked(own)) return Target(pkg, own)
        val site = pages[pkg]?.let { host -> matchDomainRule(host, domainRules) { it.pattern } }
        return if (site != null && isBlocked(site)) Target(site.pattern, site) else Target(pkg, own)
    }

    /** Call whenever the foreground package, a browser's page or the rules change. */
    private fun retarget(now: Long) {
        val next = foreground?.let(::targetOf)
        val previous = current
        if (next?.obj == previous?.obj) {
            current = next
        } else {
            flushUsage(now)
            previous?.let { tracker.leave(it.obj, now) }
            current = next
            next?.let { tracker.enter(it.obj, now) }
            if (overlay != null && next?.obj != overlayObj) {
                // Left the warning with a system gesture instead of a button: counts as Thoát.
                overlayEventId?.let { id -> scope.launch { repo.autoExit(id, now) } }
                dismissOverlay()
            }
        }
        evaluate(now)
    }

    private fun isBlocked(rule: TagRuleEntity?): Boolean = Tag.fromId(rule?.tag)?.blocked == true

    /** Shows the warning for what is in front if it is blocked, not allowed right now, and its delay is over. */
    private fun evaluate(now: Long) {
        if (!screenOn || overlay != null || !repo.prefs.protectionEnabled) return
        val target = current ?: return
        val rule = target.rule?.takeIf(::isBlocked) ?: return
        val window = windows[target.obj]
        if (window != null && window.expiresAt > now) return
        // The delay lets a game load; a website has none.
        val delaySeconds = if (rule.kind == KIND_DOMAIN) 0 else effectiveDelay(rule.delaySeconds, rule.tag, settings.tagDelays)
        if (!tracker.isDue(target.obj, now, delaySeconds * 1000L)) return
        showWarning(target.obj, rule, now)
    }

    private fun reportPage(pkg: String, host: String?) {
        if (pages[pkg] == host) return
        val now = System.currentTimeMillis()
        // Right after Thoát on a site the old page may still be there while the empty one opens.
        if (host != null && now < justExitedUntil &&
            matchDomainRule(host, domainRules) { it.pattern }?.pattern == justExited
        ) {
            return
        }
        pages[pkg] = host
        if (pkg == foreground) retarget(now)
    }

    private fun onTick(now: Long) {
        if (!screenOn) return
        for (window in windows.values.toList()) {
            if (!window.headsUpSent && now >= window.expiresAt - 60_000 && now < window.expiresAt) {
                val sent = window.copy(headsUpSent = true)
                windows[window.obj] = sent
                scope.launch { repo.markHeadsUpSent(window) }
                Notifier.headsUp(this, InstalledApps.label(this, window.obj))
            }
            if (now >= window.expiresAt) {
                windows.remove(window.obj)
                scope.launch { repo.removeAllowWindow(window.obj) }
            }
        }
        evaluate(now)
        if (now - lastFlush >= 60_000) flushUsage(now)
        // While the phone is in use, sync about once a minute (the worker covers the rest).
        val app = application as DopaDamApp
        app.appScope.launch { app.sync.maybeSync() }
    }

    /** Adds the time since the last flush to the tag of the app in front (not while the warning covers it). */
    private fun flushUsage(now: Long) {
        lastFlush = now
        val target = current
        val start = segmentStart
        segmentStart = now
        if (target == null || !screenOn || overlay != null || now <= start) return
        val tag = target.rule?.tag ?: return
        if (tag == Tag.IGNORE.id) return
        val seconds = (now - start) / 1000.0
        scope.launch { repo.addUsage(tag, seconds, now) }
    }

    private fun showWarning(obj: String, rule: TagRuleEntity, now: Long) {
        flushUsage(now)
        tracker.markWarned(obj)
        val eventId = UUID.randomUUID().toString()
        val browser = if (rule.kind == KIND_DOMAIN) foreground else null
        val ov = WarningOverlay(this, actionsFor(obj, browser, eventId))
        overlay = ov
        overlayObj = obj
        overlayEventId = eventId
        shownEventId = eventId
        ov.show()
        requestAudioFocus()
        scope.launch {
            val (_, plan) = repo.recordWarning(eventId, obj, rule.tag, now)
            val budget = repo.budgetView(now)
            val study = repo.studyStatus(now)
            if (overlay !== ov) return@launch
            ov.update(
                WarningUiState(
                    appLabel = InstalledApps.label(this@GuardService, obj),
                    countThisHour = plan.n + 1,
                    lockSeconds = plan.lockSeconds,
                    allowOptions = plan.allowOptions,
                    riskRaised = plan.riskRaised,
                    usedMinutes = budget.usedMinutes,
                    budgetMinutes = budget.budgetMinutes,
                    studyLabel = if (study.active) study.label else null,
                    studyMinutesLeft = study.endsAt?.let { ceil((it - now) / 60_000.0).toInt() },
                    activities = ACTIVITIES,
                ),
            )
        }
    }

    /** [browser] is set when [obj] is a website open in it. */
    private fun actionsFor(obj: String, browser: String?, eventId: String) = object : WarningActions {
        override fun exit() {
            val now = System.currentTimeMillis()
            scope.launch { repo.decide(eventId, Decision.EXIT, null, null, null, now) }
            if (browser != null) leaveSite(obj, browser, now) else leaveToHome(obj, now)
        }

        override fun enter(minutes: Int) {
            val now = System.currentTimeMillis()
            scope.launch {
                val error = repo.decide(eventId, Decision.ENTER, minutes, null, null, now)
                if (error == null) {
                    windows[obj] = AllowWindowEntity(obj, now + minutes * 60_000L)
                    segmentStart = System.currentTimeMillis()
                    dismissOverlay()
                } else {
                    overlay?.let { ov -> ov.current()?.let { ov.update(it.copy(error = error.message)) } }
                }
            }
        }

        override fun alternative(activity: String, minutes: Int) {
            val now = System.currentTimeMillis()
            scope.launch {
                if (repo.decide(eventId, Decision.ALTERNATIVE, null, activity, minutes, now) != null) return@launch
                val studyLabel = overlay?.current()?.studyLabel
                if (browser != null) {
                    leaveSite(obj, browser, now)
                    performGlobalAction(GLOBAL_ACTION_HOME)
                } else {
                    leaveToHome(obj, now)
                }
                val endsAt = now + minutes * 60_000L
                Notifier.timerRunning(this@GuardService, activity, endsAt)
                ActivityTimer.schedule(this@GuardService, activity, minutes, studyLabel, endsAt)
            }
        }
    }

    private fun leaveToHome(pkg: String, now: Long) {
        justExited = pkg
        justExitedUntil = now + EXIT_GRACE_MS
        dismissOverlay()
        // We are sending the user home: stop treating the blocked app as the one in front right away,
        // otherwise the next tick could warn again before the home screen reports itself.
        if (current?.obj == pkg) {
            tracker.leave(pkg, now)
            current = null
            foreground = null
        }
        performGlobalAction(GLOBAL_ACTION_HOME)
    }

    /**
     * Leaving a website. The tab would still show the page and opening the browser again would only
     * warn again, so the browser gets an empty page on top.
     */
    private fun leaveSite(obj: String, browser: String, now: Long) {
        justExited = obj
        justExitedUntil = now + EXIT_GRACE_MS
        dismissOverlay()
        pages[browser] = null
        // The time spent on the warning does not count as use of the site.
        segmentStart = now
        retarget(now)
        val blank = Intent(Intent.ACTION_VIEW, Uri.parse("about:blank"))
            .setPackage(browser)
            .putExtra(Browser.EXTRA_APPLICATION_ID, packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { startActivity(blank) }.onFailure { performGlobalAction(GLOBAL_ACTION_HOME) }
        // A page that is still there after the grace time gets the warning again.
        handler.postDelayed({ WebGuardService.recheck() }, EXIT_GRACE_MS + 200)
    }

    private fun dismissOverlay() {
        overlay?.dismiss()
        overlay = null
        overlayObj = null
        overlayEventId = null
        shownEventId = null
        abandonAudioFocus()
    }

    /** Taking audio focus makes most video apps pause behind the warning. */
    private fun requestAudioFocus() {
        val audio = getSystemService(AudioManager::class.java) ?: return
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            .build()
        audio.requestAudioFocus(request)
        focusRequest = request
    }

    private fun abandonAudioFocus() {
        val request = focusRequest ?: return
        getSystemService(AudioManager::class.java)?.abandonAudioFocusRequest(request)
        focusRequest = null
    }

    private fun onPackageAdded(intent: Intent) {
        if (intent.getBooleanExtra(Intent.EXTRA_REPLACING, false)) return
        val pkg = intent.data?.schemeSpecificPart ?: return
        if (rules.containsKey(pkg) || !InstalledApps.isLauncherApp(this, pkg)) return
        Notifier.newApp(this, pkg, InstalledApps.label(this, pkg))
    }

    /** What the time and the warning belong to: a package, or a website's pattern. */
    private data class Target(val obj: String, val rule: TagRuleEntity?)

    companion object {
        private const val TICK_MS = 2000L
        private const val EXIT_GRACE_MS = 1500L

        @Volatile
        private var instance: WeakReference<GuardService>? = null

        /** The warning on screen right now, so the periodic tidy-up never closes it (same process as the worker). */
        @Volatile
        var shownEventId: String? = null
            private set

        /** True while the system has the service connected (it can still be enabled but killed). */
        val isRunning: Boolean get() = instance?.get() != null

        /** The address bar of [pkg] shows [host] (null: not a website). Main thread only. */
        fun onPage(pkg: String, host: String?) {
            instance?.get()?.reportPage(pkg, host)
        }

        /** Nobody watches the address bars any more, so what was known about them is stale. Main thread only. */
        fun onWebGuardGone() {
            instance?.get()?.run {
                pages.clear()
                retarget(System.currentTimeMillis())
            }
        }
    }
}
