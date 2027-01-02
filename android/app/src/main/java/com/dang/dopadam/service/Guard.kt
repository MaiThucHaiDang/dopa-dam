package com.dang.dopadam.service

import android.app.ActivityManager
import android.app.KeyguardManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Browser
import android.telecom.TelecomManager
import androidx.compose.ui.unit.Density
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.MainActivity
import com.dang.dopadam.core.Settings
import com.dang.dopadam.core.Tag
import com.dang.dopadam.core.effectiveDelay
import com.dang.dopadam.core.matchDomainRule
import com.dang.dopadam.data.AllowWindowEntity
import com.dang.dopadam.data.KIND_APP
import com.dang.dopadam.data.KIND_DOMAIN
import com.dang.dopadam.data.TagRuleEntity
import com.dang.dopadam.logic.ACTIVITIES
import com.dang.dopadam.logic.ALTERNATIVES_COUNTED
import com.dang.dopadam.logic.Decision
import com.dang.dopadam.logic.OpenTracker
import com.dang.dopadam.logic.URL_BAR_IDS
import com.dang.dopadam.ui.dam.BURST_COVERED_MS
import com.dang.dopadam.ui.dam.CREST
import com.dang.dopadam.ui.dam.Opening
import com.dang.dopadam.ui.dam.WallCache
import com.dang.dopadam.ui.warning.WarningActions
import com.dang.dopadam.ui.warning.WarningUiState
import java.lang.ref.WeakReference
import java.util.UUID
import kotlin.math.ceil
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** What only the service around the guard can do. */
interface Hands {
    fun home()

    /** The back key for whatever is in front; false where that is not possible. */
    fun back(): Boolean

    /** The wall can be put up; without it nothing else may happen either. */
    fun mayDraw(): Boolean
}

/**
 * Told which app comes to the front (never what is on its screen), it covers entertainment apps with the warning
 * overlay. Also counts time per tag for the daily budget. Runs in [GuardService] (accessibility) or in
 * [UsageGuardService] (usage access, for people whose bank app refuses any accessibility service).
 * Websites are covered the same way when the optional [WebGuardService] reports them ([onPage]).
 */
class Guard(private val service: Service, private val hands: Hands) : ContextWrapper(service) {
    private val repo get() = (service.application as DopaDamApp).repository
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val handler = Handler(Looper.getMainLooper())
    private val tracker = OpenTracker()

    private var ignored: Set<String> = emptySet()

    /** What comes to the front when an app is left: the home screens, DopaDam and the phone app with a call. */
    private var elsewhere: Set<String> = emptySet()
    private var homes: Set<String> = emptySet()
    private var rules: Map<String, TagRuleEntity> = emptyMap()
    private var domainRules: List<TagRuleEntity> = emptyList()
    /** Browser package to the host its address bar last showed. */
    private val pages = HashMap<String, String?>()

    /** Browsers whose blocked page was opened from another page: that one is a step back. */
    private val pageBefore = HashSet<String>()

    /** The unguarded app used last, where leaving goes back to; null once the home screen was there. */
    private var cameFrom: String? = null

    /** The same for the browser in front: the app whose link opened it. */
    private var browserFrom: String? = null
    private var settings = Settings()
    private val windows = HashMap<String, AllowWindowEntity>()

    /** Length of each open window, for the timer's water level. Lost with the process; then the rest counts as the whole. */
    private val windowLength = HashMap<String, Long>()
    private lateinit var session: SessionUi

    /** The package in front, and what that counts as (see [targetOf]). */
    private var foreground: String? = null
    private var current: Target? = null
    private var segmentStart = 0L
    private var lastFlush = 0L
    private var screenOn = true
    /** The screen is on but still locked: what is in front is not being used. */
    private var locked = false
    /** The app just left reported itself again during the grace: opened anew, or only a last word? */
    private var returned: String? = null
    /** When something else first reported after the last Thoát; 0 until then. As [justExitedUntil], on the clock that nobody can set. */
    private var otherSince = 0L
    /** App and event of a wall that went away with the screen. */
    private var unanswered: Pair<String, String>? = null

    private var overlay: WarningOverlay? = null
    private var overlayObj: String? = null
    private var overlayEventId: String? = null

    /** The app behind the wall, and when it last reported itself (on the clock that nobody can set). */
    private var overlayPkg: String? = null
    private var overlayPkgAt = 0L
    private var overlaySince = 0L
    /** The wall is away because the phone rings, and for a moment after: the call screen needs time to come. */
    private var quietUntil = 0L
    private lateinit var sound: Sound

    /** Something else was already playing before the app came to the front: the user's music, which goes on after Thoát. */
    private var othersPlay = false
    private var playedBefore = false

    /** Left during its visit and still heard: in a floating window, or playing in the background. */
    private var lingering: String? = null

    /** When the app behind the wall last showed a screen of its own. */
    private var lastScreen: String? = null
    private var lastScreenAt = 0L
    private var justExited: String? = null
    private var justExitedUntil = 0L

    /** Left for the home screen by Thoát, and the app's report during the grace was the last one of all. */
    private var sentHome = false
    private var lastWord = false
    /** The wall was left with a gesture, not with Thoát: only [checkLastWord] looks at what the app says after that. */
    private var swipedHome = false

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val now = System.currentTimeMillis()
            when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    flushUsage(now)
                    screenOn = false
                    // With a paid account a film goes on as sound with the screen off.
                    current?.obj?.let { if (it in windows && !othersPlay) lingering = it }
                    // Nobody answered yet: the same question comes back with the screen, not a new one.
                    overlayObj?.let { obj -> overlayEventId?.let { unanswered = obj to it } }
                    dismissOverlay()
                }
                Intent.ACTION_SCREEN_ON -> {
                    screenOn = true
                    segmentStart = now
                    locked = getSystemService(KeyguardManager::class.java).isKeyguardLocked
                }
                Intent.ACTION_USER_PRESENT -> {
                    locked = false
                    segmentStart = now
                    evaluate(now)
                }
                Intent.ACTION_PACKAGE_ADDED -> onPackageAdded(intent)
                // The Home button at the wall is Thoát. An app that is still starting may report itself after the home
                // screen has, so its reports alone would leave the wall there.
                CLOSE_DIALOGS -> if (intent.getStringExtra("reason") == "homekey") homePressed(now)
            }
        }
    }

    private fun homePressed(now: Long) {
        val obj = overlayObj ?: return
        val event = overlayEventId ?: return
        if (SystemClock.elapsedRealtime() - overlaySince < LATE_HOME_MS) return
        scope.launch { repo.decide(event, Decision.EXIT, null, null, null, now) }
        leaveApp(obj, now, home = true)
    }

    private val sessionTick = object : Runnable {
        override fun run() {
            val now = System.currentTimeMillis()
            onSession(now)
            // On the second of the window that is running, so the numbers change evenly.
            val left = windows[session.obj]?.let { it.expiresAt - System.currentTimeMillis() } ?: 0
            handler.postDelayed(this, if (left > 0) (left % 1000) + 15 else 1000)
        }
    }

    private val tick = object : Runnable {
        override fun run() {
            onTick(System.currentTimeMillis())
            handler.postDelayed(this, TICK_MS)
        }
    }

    fun start() {
        session = SessionUi(this, repo.prefs) { closeGate() }
        sound = Sound(this, handler)
        instance = WeakReference(this)
        ignored = setOf("android", "com.android.systemui") + InstalledApps.PERMISSION_DIALOGS + InstalledApps.keyboardPackages(this)
        // The settings app holds a stand-in home screen for the first seconds after a start.
        homes = InstalledApps.homePackages(this) - "com.android.settings"
        elsewhere = homes + packageName +
            setOfNotNull(getSystemService(TelecomManager::class.java)?.defaultDialerPackage, "com.android.incallui", "com.samsung.android.incallui")
        startGuardForeground()
        ContextCompat.registerReceiver(
            this,
            receiver,
            IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_USER_PRESENT)
                addAction(CLOSE_DIALOGS)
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
            // First: a rule without the visits would drop a new wall in the middle of one.
            repo.allowWindows().forEach {
                windows[it.obj] = it
                repo.prefs.getLong("length:${it.obj}").takeIf { ms -> ms > 0 }?.let { ms -> windowLength[it.obj] = ms }
            }
            val now = System.currentTimeMillis()
            for (open in windows.values) {
                if (open.expiresAt > now) Notifier.gateOpen(this@Guard, open.obj, InstalledApps.label(this@Guard, open.obj), open.expiresAt)
            }
            repo.observeRules().collect { list ->
                rules = list.filter { it.kind == KIND_APP }.associateBy { it.pattern }
                domainRules = list.filter { it.kind == KIND_DOMAIN }
                retarget(System.currentTimeMillis())
            }
        }
        scope.launch { repo.observeSettings().collect { settings = it } }
        Notifier.cancelAccessibilityLost(this)
        handler.post(tick)
        handler.post(sessionTick)
        repo.prefs.guardSeen = true
        // Paint the wall now, so the first warning only has to drop it.
        val metrics = resources.displayMetrics
        scope.launch { WallCache.get(metrics.widthPixels, (metrics.heightPixels * (1 - CREST)).toInt(), Density(metrics.density)) }
    }

    fun startGuardForeground() {
        // Keeps the process in the foreground class so aggressive phones are less likely to kill it.
        try {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            } else {
                0
            }
            ServiceCompat.startForeground(service, Notifier.ID_GUARD, Notifier.guard(this), type)
        } catch (e: RuntimeException) {
            // The accessibility service keeps working without the foreground notification.
        }
    }

    fun isGuarded(pkg: String): Boolean = isBlocked(rules[pkg])

    /** A window of [pkg] came to the front; [gone]: it only took one of its panes away. */
    fun onWindow(pkg: String, className: String?, gone: Boolean = false) {
        if (pkg in ignored) return
        // Our overlay window also produces events (when it appears and when it goes away): only
        // DopaDam's own screen counts as switching to DopaDam.
        if (pkg == packageName && className?.endsWith(".MainActivity") != true) return
        // The list of recent apps closes a second after the app chosen in it has opened, and says so with one of its
        // views. Only the home screen itself (an activity) means that the app was left.
        if (pkg in elsewhere && className?.startsWith("android.") == true) return
        // Sign-in sheets and the like of Google's services lie over an app; the app behind the wall is still there.
        if (overlay != null && pkg == PLAY_SERVICES) return
        // The same during a visit, for anything that is not an app of its own (share sheets, sign-in, chat bubbles): the
        // app below does not always report again when they close, and its time would never run out.
        if (pkg != foreground && current?.obj?.let { it in windows } == true && liesOver(pkg, className)) return
        // Nor do bare views: the search page beside the home screen reports one right after it, and an app that was
        // left while starting still clears its splash.
        if (gone) return
        if (overlay != null && (pkg != overlayPkg || foreground in homes) && className?.startsWith("android.") == true) return
        val now = System.currentTimeMillis()
        // Right after Thoát the blocked app may still report itself while the home screen opens. Opened again it
        // reports most of a second after the home screen, the time a finger needs: looked at when the grace is over.
        val up = SystemClock.elapsedRealtime()
        if (className?.startsWith("android.") != true) {
            lastScreen = pkg
            lastScreenAt = up
            noteScreen(pkg)
            if (overlay != null && pkg == overlayPkg) {
                overlayPkgAt = up
                // Still starting, it opened its next screen over the cover.
                handler.removeCallbacks(coverAgain)
                handler.postDelayed(coverAgain, COVER_AGAIN_MS)
            }
        }
        // The list of recent apps ends in a report of the home screen, a few hundredths of a second after the app
        // chosen in it. No finger is that quick.
        if (overlay != null && pkg in homes && up - overlayPkgAt < ECHO_MS) return
        if (pkg in homes) evicted = null
        // Opened only to end its floating window, it may still be on its way through its first screens.
        if (pkg == evicted && up < evictedUntil) {
            handler.removeCallbacks(evictAgain)
            if (lastScreenAt == up) handler.postDelayed(evictAgain, COVER_AGAIN_MS)
            return
        }
        if (pkg == justExited && up < justExitedUntil) {
            // Opened anew it comes with a screen of its own, not with a bare view.
            if (className?.startsWith("android.") == true) return
            lastWord = true
            handler.removeCallbacks(checkLastWord)
            if (sentHome) handler.postDelayed(checkLastWord, justExitedUntil - up + 50)
            if (swipedHome || up - otherSince < REOPEN_MS || otherSince == 0L) return
            returned = pkg
            handler.removeCallbacks(checkReturned)
            handler.postDelayed(checkReturned, justExitedUntil - up + 50)
            return
        }
        returned = null
        lastWord = false
        if (otherSince == 0L) otherSince = up
        onForeground(pkg, now)
    }

    private var evicted: String? = null
    private var evictedUntil = 0L
    private var evictedTo: Intent? = null
    private val evictAgain = Runnable { evictedTo?.let { runCatching { startActivity(it) } } }

    private val checkReturned = Runnable {
        val pkg = returned ?: return@Runnable
        returned = null
        lastWord = false
        if (screenOn) onForeground(pkg, System.currentTimeMillis())
    }

    /**
     * Nothing came after the app's report: it was opened again within the blink of an eye, too soon to tell from its
     * last word. Home it is, where the phone should be anyway; opened from there it meets the wall.
     */
    private val checkLastWord = Runnable {
        if (lastWord && returned == null && overlay == null && screenOn) goHome()
        lastWord = false
    }

    private val coverAgain = Runnable { if (overlay != null) CoverActivity.show(this) }

    /** A screen of [pkg] that lies over the app in front instead of replacing it. */
    private fun liesOver(pkg: String, className: String?): Boolean {
        if (pkg in elsewhere || pkg in rules && isBlocked(rules[pkg])) return false
        return !InstalledApps.isLauncherApp(this, pkg) || className != null && !InstalledApps.isActivity(this, pkg, className)
    }

    /** Asks the system again only while the screen was locked when it went on. */
    private fun isLocked(): Boolean {
        if (locked) {
            locked = getSystemService(KeyguardManager::class.java).isKeyguardLocked
            // The minutes on the lock screen belong to no app.
            if (!locked) segmentStart = System.currentTimeMillis()
        }
        return locked
    }

    /** The phone rings: the wall lies over everything, also over the call. It waits until the call is answered or gone. */
    private fun isRinging(): Boolean = getSystemService(AudioManager::class.java)?.mode == AudioManager.MODE_RINGTONE

    fun stop() {
        flushUsage(System.currentTimeMillis())
        handler.removeCallbacksAndMessages(null)
        dismissOverlay()
        session.hide()
        for (obj in windows.keys) Notifier.cancelGate(this, obj)
        runCatching { unregisterReceiver(receiver) }
        scope.cancel()
        if (instance?.get() === this) instance = null
    }

    /** A real screen of [pkg] is there, not just a view: the search page beside the home screen is no app to go back to. */
    private fun noteScreen(pkg: String) {
        if (pkg in elsewhere) {
            cameFrom = null
        } else if (pkg != cameFrom && !isBlocked(rules[pkg]) && InstalledApps.isLauncherApp(this, pkg)) {
            if (pkg in URL_BAR_IDS) browserFrom = cameFrom
            cameFrom = pkg
            // Another app was opened after Thoát: what it plays is none of ours.
            if (overlay == null) sound.release()
        }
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
            previous?.let {
                tracker.leave(it.obj, SystemClock.elapsedRealtime())
                // The home screen and the search page beside it follow each other: that must not call the look off.
                if (it.obj in windows && !othersPlay) {
                    leftBehind = it.obj
                    handler.removeCallbacks(checkLingering)
                    handler.postDelayed(checkLingering, LINGER_MS)
                }
            }
            if (next != null && isBlocked(next.rule)) othersPlay = playedBefore && lingering != next.obj
            if (next?.obj == lingering) lingering = null
            current = next
            next?.let { tracker.enter(it.obj, SystemClock.elapsedRealtime()) }
            if (overlay != null && next?.obj != overlayObj) {
                handler.removeCallbacks(checkLeft)
                handler.postDelayed(checkLeft, LEFT_MS)
            }
        }
        evaluate(now)
        // The timer belongs to the app it counts for: it goes with it, not a second later.
        if (session.obj != null && session.obj != current?.obj) session.hide()
    }

    private var leftBehind: String? = null
    private val checkLingering = Runnable {
        leftBehind?.let { if (current?.obj != it && it in windows && sound.isPlaying) lingering = it }
        leftBehind = null
    }

    /**
     * The warning was left with a system gesture instead of a button: counts as Thoát. Not at once, because an app that
     * is just starting may show the home screen for an instant between two of its screens.
     */
    private val checkLeft = Runnable {
        if (overlay == null || current?.obj == overlayObj) return@Runnable
        // From app to app without the home screen: the other half of a split screen reported itself (or the app opened
        // another one). The app behind the wall may be in full view, so the question stays.
        // Another page of the same browser is not: that one was left.
        if (foreground?.let { it !in elsewhere && it != overlayPkg } == true) return@Runnable
        val now = System.currentTimeMillis()
        overlayEventId?.let { id -> scope.launch { repo.autoExit(id, now) } }
        val app = overlayPkg?.takeIf { it == overlayObj && foreground in homes }
        dismissOverlay(gone = foreground in homes)
        if (app != null) {
            // As after Thoát: an app left while it was starting has a last word.
            justExited = app
            sentHome = true
            swipedHome = true
            lastWord = false
            otherSince = SystemClock.elapsedRealtime() - LEFT_MS
            justExitedUntil = otherSince + EXIT_GRACE_MS
            end(app)
        }
        evaluate(now)
    }

    private fun isBlocked(rule: TagRuleEntity?): Boolean = Tag.fromId(rule?.tag)?.blocked == true

    /** Shows the warning for what is in front if it is blocked, not allowed right now, and its delay is over. */
    private fun evaluate(now: Long) {
        if (!screenOn || overlay != null || !repo.prefs.protectionEnabled || isLocked() || isRinging() || SystemClock.elapsedRealtime() < quietUntil) return
        val target = current ?: return
        if (!hands.mayDraw()) return
        val rule = target.rule?.takeIf(::isBlocked) ?: return
        val window = windows[target.obj]
        if (window != null) {
            // A window much longer than it was given: the clock was set back meanwhile.
            val length = windowLength[target.obj] ?: LONGEST_VISIT_MS
            if (window.expiresAt > now && window.expiresAt - now <= length + 60_000) return
            // It ran out in front of the user: the dam bursts instead of the wall dropping again.
            if (session.obj == target.obj) return timeUp(target, now)
            closeWindow(target.obj)
        }
        // The delay lets a game load; a website has none.
        val delaySeconds = if (rule.kind == KIND_DOMAIN) 0 else effectiveDelay(rule.delaySeconds, rule.tag, settings.tagDelays)
        if (!tracker.isDue(target.obj, SystemClock.elapsedRealtime(), delaySeconds * 1000L)) return
        showWarning(target.obj, rule, now)
    }

    private fun reportPage(pkg: String, host: String?) {
        if (pages[pkg] == host) return
        val now = System.currentTimeMillis()
        // Right after Thoát on a site the old page may still be there while the empty one opens.
        if (host != null && SystemClock.elapsedRealtime() < justExitedUntil &&
            matchDomainRule(host, domainRules) { it.pattern }?.pattern == justExited
        ) {
            stillOnPage = true
            return
        }
        if (isBlockedSite(host)) {
            val before = pages[pkg]
            if (before == null) pageBefore -= pkg else if (!isBlockedSite(before)) pageBefore += pkg
        }
        pages[pkg] = host
        if (pkg == foreground) retarget(now)
    }

    private fun isBlockedSite(host: String?): Boolean = host != null && isBlocked(matchDomainRule(host, domainRules) { it.pattern })

    private fun onTick(now: Long) {
        // Until [checkLingering] has looked, what is heard may be the app that was just left.
        if (overlay == null && !isBlocked(current?.rule) && leftBehind == null) playedBefore = sound.isPlaying && lingering == null
        val heard = lingering?.takeIf { obj -> windows[obj]?.let { now >= it.expiresAt } == true }
        // Only the sound can be stopped now; a floating window is closed when the screen is used again.
        if (heard != null && (!screenOn || isLocked()) && sound.isPlaying) {
            sound.silence()
            silenced = heard
        }
        if (!screenOn) return
        val asked = overlayObj
        val event = overlayEventId
        if (isRinging()) quietUntil = SystemClock.elapsedRealtime() + QUIET_MS
        if (asked != null && event != null && isRinging()) {
            unanswered = asked to event
            dismissOverlay()
        }
        if (heard != null && !isLocked() && heard != current?.obj && overlay == null && !isRinging()) {
            lingering = null
            if (sound.isPlaying || silenced == heard) endLingering(heard)
            silenced = null
        }
        for (window in windows.values.toList()) if (now >= window.expiresAt && window.obj != current?.obj) closeWindow(window.obj)
        evaluate(now)
        // Closer together during a visit: it ends when the day's budget does.
        if (now - lastFlush >= if (windows.isEmpty()) 60_000 else 20_000) {
            flushUsage(now)
            DamWidget.refresh(this)
        }
        // While the phone is in use, sync about once a minute (the worker covers the rest).
        val app = service.application as DopaDamApp
        app.appScope.launch { app.sync.maybeSync() }
    }

    private var silenced: String? = null

    /**
     * The time is over for an app that plays on in a floating window or in the background. Opened again the floating
     * window becomes the whole app, and DopaDam's own screen goes over that.
     */
    private fun endLingering(obj: String) {
        val app = if (domainRules.any { it.pattern == obj }) null else packageManager.getLaunchIntentForPackage(obj)
        val minutes = ((windowLength[obj] ?: 0) / repo.visitMinuteMs).toInt()
        flushUsage(System.currentTimeMillis())
        closeWindow(obj)
        burstOut(obj, minutes, site = false, browser = null, reopen = app)
    }

    private fun closeWindow(obj: String) {
        windows.remove(obj)
        windowLength.remove(obj)
        repo.prefs.putLong("length:$obj", 0)
        scope.launch { repo.removeAllowWindow(obj) }
        Notifier.cancelGate(this, obj)
    }

    /** Once a second: the floating timer, its banners and the countdown, for the app in front only. */
    private fun onSession(now: Long) {
        val target = current
        val window = target?.let { windows[it.obj] }
        if (!screenOn || overlay != null || target == null || window == null || !isBlocked(target.rule) || !repo.prefs.protectionEnabled || isLocked()) {
            session.hide()
            return
        }
        val left = window.expiresAt - now
        if (left <= 0 || left > (windowLength[target.obj] ?: LONGEST_VISIT_MS) + 60_000) return evaluate(now)
        session.show(target.obj, left, windowLength.getOrPut(target.obj) { left })
    }

    /** "Đóng đập": the user ends the visit before the time is over. */
    private fun closeGate(which: String? = null) {
        val now = System.currentTimeMillis()
        val obj = which ?: session.obj ?: return
        val target = current?.takeIf { it.obj == obj }
        session.hide()
        closeWindow(obj)
        if (target != null) leave(target, now)
    }

    private fun leave(target: Target, now: Long) {
        val browser = foreground
        if (target.rule?.kind == KIND_DOMAIN && browser != null) leaveSite(target.obj, browser, now) else leaveApp(target.obj, now)
    }

    /**
     * The time chosen with Vào is over while the app is still in front: the flood covers it, and under the flood the
     * phone goes to DopaDam's "Hết giờ" screen. This is not a new opening, so it is not counted as one.
     */
    private fun timeUp(target: Target, now: Long) {
        val minutes = ((windowLength[target.obj] ?: 0) / repo.visitMinuteMs).toInt()
        flushUsage(now)
        closeWindow(target.obj)
        tracker.leave(target.obj, SystemClock.elapsedRealtime())
        val browser = foreground
        val site = target.rule?.kind == KIND_DOMAIN
        if (site && browser != null) pages[browser] = null
        current = null
        foreground = null
        burstOut(target.obj, minutes, site, browser, reopen = null)
    }

    /** The flood, and under it DopaDam's "Hết giờ" screen in place of [obj]. */
    private fun burstOut(obj: String, minutes: Int, site: Boolean, browser: String?, reopen: Intent?) {
        val label = InstalledApps.label(this, obj)
        // The browser shows an empty page by then: nothing to go back to there.
        afterTimeUp = if (site) browserFrom else cameFrom
        session.hide()
        // For good: otherwise it plays on in the background once the sound is free again.
        sound.silence()
        sound.hold()
        session.burst("Hết giờ $label")
        // From this moment it is not the app in front any more: a tick or an event of its own during the flood
        // would meet a closed window and drop the wall as if it had been opened again.
        justExited = obj
        sentHome = false
        swipedHome = false
        otherSince = 0L
        justExitedUntil = SystemClock.elapsedRealtime() + BURST_COVERED_MS + EXIT_GRACE_MS
        handler.postDelayed({
            if (site && browser != null) leaveSite(obj, browser, System.currentTimeMillis())
            justExited = obj
            otherSince = 0L
            justExitedUntil = SystemClock.elapsedRealtime() + EXIT_GRACE_MS
            val open = MainActivity.timeUp(this, label, minutes)
            handler.postDelayed({
                if (reopen != null) {
                    evicted = obj
                    evictedUntil = SystemClock.elapsedRealtime() + EVICT_MS
                    evictedTo = open
                }
                runCatching { if (reopen != null) startActivities(arrayOf(reopen.addFlags(CoverActivity.QUIETLY), open)) else startActivity(open) }
            }, if (site) 250 else 0)
        }, BURST_COVERED_MS)
        handler.postDelayed({
            sound.silence(if (site) 0 else LATE_START_MS)
            if (!site) end(obj)
            // Some phones refuse to open an app from the background: never leave the user in the app that is over.
            if (foreground != packageName) hands.home()
        }, BURST_COVERED_MS + 1100)
    }

    /** Adds the time since the last flush to the tag of the app in front (not while the warning covers it). */
    private fun flushUsage(now: Long) {
        lastFlush = now
        val away = isLocked()
        val target = current
        val start = segmentStart
        segmentStart = now
        if (target == null || !screenOn || overlay != null || now <= start || away) return
        val tag = target.rule?.tag ?: return
        if (tag == Tag.IGNORE.id) return
        // Written down every minute: a longer stretch means that the clock was moved.
        val seconds = ((now - start) / 1000.0).coerceAtMost(LONGEST_SEGMENT_S)
        scope.launch {
            repo.addUsage(tag, seconds, now)
            if (windows.isNotEmpty() && repo.budgetView(now).over) endAtBudget()
        }
    }

    /** The day's budget is used up: every running visit is over now, in front, floating or in the background. */
    private fun endAtBudget() {
        val now = System.currentTimeMillis()
        for (open in windows.values.toList()) {
            if (open.expiresAt <= now) continue
            windowLength[open.obj]?.let { windowLength[open.obj] = (it - (open.expiresAt - now)).coerceAtLeast(0) }
            windows[open.obj] = open.copy(expiresAt = now)
        }
        evaluate(now)
    }

    private fun showWarning(obj: String, rule: TagRuleEntity, now: Long) {
        flushUsage(now)
        tracker.markWarned(obj)
        val eventId = UUID.randomUUID().toString()
        val browser = if (rule.kind == KIND_DOMAIN) foreground else null
        val ov = WarningOverlay(this, actionsFor(obj, browser, eventId))
        val replaced = unanswered?.takeIf { it.first == obj }?.second
        unanswered = null
        overlay = ov
        overlayPkg = foreground
        overlaySince = SystemClock.elapsedRealtime()
        overlayPkgAt = overlaySince
        overlayObj = obj
        overlayEventId = eventId
        shownEventId = eventId
        ov.show()
        sound.hold()
        CoverActivity.show(this)
        handler.postDelayed({ if (overlay === ov) repo.prefs.coverRefused = !CoverActivity.isUp }, COVER_REFUSED_MS)
        scope.launch {
            replaced?.let { repo.forgetWarning(it) }
            val (_, plan) = repo.recordWarning(eventId, obj, rule.tag, now)
            val budget = repo.budgetView(now)
            val study = repo.studyStatus(now)
            val alternatives = repo.stats(now, 1).last().alternative
            if (overlay !== ov) return@launch
            ov.update(
                WarningUiState(
                    appLabel = InstalledApps.label(this@Guard, obj),
                    countThisHour = plan.n + 1,
                    lockSeconds = plan.lockSeconds,
                    allowOptions = plan.allowOptions,
                    riskRaised = plan.riskRaised && !budget.over,
                    budgetOver = budget.over,
                    usedMinutes = budget.usedMinutes,
                    budgetMinutes = budget.budgetMinutes,
                    studyLabel = if (study.active) study.label else null,
                    studyMinutesLeft = study.endsAt?.let { ceil((it - now) / 60_000.0).toInt() },
                    activities = ACTIVITIES,
                    seed = (now / 1000).toInt(),
                    alternativePays = alternatives < ALTERNATIVES_COUNTED,
                ),
            )
        }
    }

    /** [browser] is set when [obj] is a website open in it. */
    private fun actionsFor(obj: String, browser: String?, eventId: String) = object : WarningActions {
        override fun exit() {
            val now = System.currentTimeMillis()
            scope.launch { repo.decide(eventId, Decision.EXIT, null, null, null, now) }
            if (browser == null) leaveApp(obj, now) else if (browser in pageBefore || browserFrom != null) stepBack(obj, browser, now) else leaveSite(obj, browser, now)
        }

        override fun enter(minutes: Int) {
            val now = System.currentTimeMillis()
            scope.launch {
                val error = repo.decide(eventId, Decision.ENTER, minutes, null, null, now)
                if (error == null) {
                    val length = minutes * repo.visitMinuteMs
                    windows[obj] = AllowWindowEntity(obj, now + length)
                    windowLength[obj] = length
                    repo.prefs.putLong("length:$obj", length)
                    segmentStart = System.currentTimeMillis()
                    // The user chose this app: its own sound takes over from whatever played before.
                    othersPlay = false
                    backTo(browser ?: obj)
                    Notifier.gateOpen(this@Guard, obj, InstalledApps.label(this@Guard, obj), now + length)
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
                    // Not at once: the empty page must come up first, or the site is still there next time.
                    handler.postDelayed({ hands.home() }, 900)
                } else {
                    leaveApp(obj, now, home = true)
                }
                val endsAt = now + minutes * 60_000L
                Notifier.timerRunning(this@Guard, activity, endsAt)
                ActivityTimer.schedule(this@Guard, activity, minutes, studyLabel, endsAt)
            }
        }
    }

    /** From the wall to the app that was asked for. */
    private fun backTo(pkg: String) {
        val covered = CoverActivity.isUp
        val since = SystemClock.elapsedRealtime()
        dismissOverlay(Opening.GATE)
        // An app that was still starting may have given up behind the cover: then it is opened from the beginning.
        if (covered) handler.postDelayed({
            if (overlay == null && screenOn && (lastScreen != pkg || lastScreenAt < since) && (foreground == null || foreground == pkg || foreground in homes)) {
                packageManager.getLaunchIntentForPackage(pkg)?.let { runCatching { startActivity(it) } }
            }
        }, BACK_MS)
    }

    /** Leaves the app in front by way of the cover: straight from a film it would shrink into a floating window. */
    private fun fromCover(next: () -> Unit) {
        if (CoverActivity.isUp || repo.prefs.coverRefused) return next()
        var gone = false
        val go = {
            if (!gone) next()
            gone = true
        }
        CoverActivity.show(this, go)
        handler.postDelayed(go, COVER_WAIT_MS)
    }

    private fun goHome() = fromCover { hands.home() }

    /** To the app that was used before [left], as it was. */
    private fun goBackTo(intent: Intent, left: String) = fromCover {
        val since = SystemClock.elapsedRealtime()
        if (runCatching { startActivity(intent) }.isFailure) hands.home()
        val stillThere = { lastScreen == left && lastScreenAt > since }
        handler.postDelayed({
            if (overlay != null || !screenOn) return@postDelayed
            if (CoverActivity.isUp) {
                hands.home()
            } else if (stillThere()) {
                // It was opened on top of that app, as one more of its screens: one step back. Where nobody can press
                // the back key that app starts anew, or its own icon would lead to the wall from now on.
                if (!hands.back()) runCatching { startActivity(Intent(intent).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK)) }
                handler.postDelayed({ if (overlay == null && screenOn && stillThere()) hands.home() }, RETURN_MS)
            }
        }, RETURN_MS)
    }

    /**
     * Ends an app that was left. From Android 14 on the system allows this to nobody: there it stays in the list of
     * recent apps, stopped and silent.
     */
    private fun end(pkg: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
        handler.postDelayed({
            if (foreground != pkg && overlayPkg?.takeIf { overlay != null } != pkg && pkg !in windows) {
                runCatching { getSystemService(ActivityManager::class.java)?.killBackgroundProcesses(pkg) }
            }
        }, END_MS)
    }

    /** Back to the app that led here, or to the home screen when there is none or [home] was asked for. */
    private fun leaveApp(pkg: String, now: Long, home: Boolean = false) {
        // Some phones let DopaDam open nothing from the background: only the home screen is sure there.
        val before = cameFrom?.takeIf { !home && it != pkg && !isBlocked(rules[it]) && !repo.prefs.coverRefused }
            ?.let { InstalledApps.reopen(this, it) }
        justExited = pkg
        sentHome = before == null
        swipedHome = false
        lastWord = false
        otherSince = 0L
        justExitedUntil = SystemClock.elapsedRealtime() + EXIT_GRACE_MS
        if (before != null) goBackTo(before, pkg) else goHome()
        end(pkg)
        // The app it goes back to may have something of its own to play soon.
        dismissOverlay(Opening.LIFT, gone = true, watchMs = if (before != null) LATE_START_BACK_MS else LATE_START_MS)
        // We are sending the user away: stop treating the blocked app as the one in front right away,
        // otherwise the next tick could warn again before the next screen reports itself.
        if (current?.obj == pkg) {
            tracker.leave(pkg, SystemClock.elapsedRealtime())
            current = null
            foreground = null
        }
    }

    /** The blocked site reported itself again after it was left. */
    private var stillOnPage = false

    /** Leaving a website that a page or an app led to: one step back in the browser, as its back button does. */
    private fun stepBack(obj: String, browser: String, now: Long) {
        justExited = obj
        sentHome = false
        swipedHome = false
        otherSince = 0L
        justExitedUntil = SystemClock.elapsedRealtime() + STEP_BACK_MS + EXIT_GRACE_MS
        dismissOverlay(Opening.LIFT, gone = true, watchMs = 0)
        CoverActivity.hide()
        pages[browser] = null
        segmentStart = now
        retarget(now)
        handler.postDelayed({
            if (overlay == null && screenOn && (foreground == null || foreground == browser)) hands.back()
        }, STEP_BACK_MS)
        handler.postDelayed({
            stillOnPage = false
            WebGuardService.recheck()
        }, STEP_BACK_MS + 800)
        handler.postDelayed({
            if (stillOnPage && overlay == null && screenOn && foreground == browser) leaveSite(obj, browser, System.currentTimeMillis())
        }, STEP_BACK_MS + 1000)
    }

    /**
     * Leaving a website for good. The tab would still show the page and opening the browser again would only
     * warn again, so the browser gets an empty page on top.
     */
    private fun leaveSite(obj: String, browser: String, now: Long) {
        justExited = obj
        sentHome = false
        swipedHome = false
        otherSince = 0L
        justExitedUntil = SystemClock.elapsedRealtime() + EXIT_GRACE_MS
        dismissOverlay(Opening.LIFT, gone = true, watchMs = 0)
        pages[browser] = null
        // The time spent on the warning does not count as use of the site.
        segmentStart = now
        retarget(now)
        val blank = Intent(Intent.ACTION_VIEW, Uri.parse("about:blank"))
            .setPackage(browser)
            .putExtra(Browser.EXTRA_APPLICATION_ID, packageName)
            .addFlags(CoverActivity.QUIETLY)
        runCatching { startActivity(blank) }.onFailure { hands.home() }
        // A page that is still there after the grace time gets the warning again.
        handler.postDelayed({ WebGuardService.recheck() }, EXIT_GRACE_MS + 200)
    }

    /**
     * [gone]: something else comes to the front now, so the app behind the cover must not appear in between; for
     * [watchMs] it may not start to play either.
     */
    private fun dismissOverlay(how: Opening? = null, gone: Boolean = false, watchMs: Long = LATE_START_MS) {
        overlay?.dismiss(how)
        overlay = null
        overlayObj = null
        overlayEventId = null
        shownEventId = null
        handler.removeCallbacks(coverAgain)
        if (!gone) CoverActivity.hide()
        // Left for good, a film would play on in the background once it gets the sound back. The user's music may.
        if (gone && (!othersPlay || sound.contested)) sound.silence(watchMs) else sound.release()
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

        /** Intent.ACTION_CLOSE_SYSTEM_DIALOGS: only sending it is closed to apps. */
        private const val CLOSE_DIALOGS = "android.intent.action.CLOSE_SYSTEM_DIALOGS"
        private const val LEFT_MS = 300L
        private const val REOPEN_MS = 800L
        private const val ECHO_MS = 250L
        /** The signal of the Home button may come half a second late, when the next wall is already there. */
        private const val LATE_HOME_MS = 400L
        private const val QUIET_MS = 4000L
        private const val COVER_AGAIN_MS = 120L
        private const val EVICT_MS = 5000L
        private const val COVER_REFUSED_MS = 2000L
        private const val COVER_WAIT_MS = 400L
        private const val BACK_MS = 900L
        private const val RETURN_MS = 700L
        /** A film may still be loading when its app is left. */
        private const val LATE_START_MS = 30_000L
        private const val LATE_START_BACK_MS = 8_000L
        private const val END_MS = 2500L
        /** The browser needs this long to be in front again and take the back key. */
        private const val STEP_BACK_MS = 400L
        /** A film in a floating window starts again at once; one that was left behind is silent by then. */
        private const val LINGER_MS = 1500L
        private const val PLAY_SERVICES = "com.google.android.gms"
        /** For windows whose length was lost with the process. */
        private const val LONGEST_VISIT_MS = 30 * 60_000L
        private const val EXIT_GRACE_MS = 1500L
        private const val LONGEST_SEGMENT_S = 90.0

        @Volatile
        private var instance: WeakReference<Guard>? = null

        /** The warning on screen right now, so the periodic tidy-up never closes it (same process as the worker). */
        @Volatile
        var shownEventId: String? = null
            private set

        /** The app used before the one whose time just ran out, for the "Hết giờ" screen. */
        @Volatile
        var afterTimeUp: String? = null
            private set

        /** A wall is on screen right now. */
        val wallIsUp: Boolean get() = instance?.get()?.overlay != null

        /** True while one of the services runs it (a service can be enabled but killed). */
        val isRunning: Boolean get() = instance?.get() != null

        /** The address bar of [pkg] shows [host] (null: not a website). Main thread only. */
        fun onPage(pkg: String, host: String?) {
            instance?.get()?.reportPage(pkg, host)
        }

        /** Closes one gate from DopaDam's own screen; false when the service is not there to do it. Main thread only. */
        fun closeGateOf(obj: String): Boolean = instance?.get()?.run { closeWindow(obj); true } ?: false

        /** The "Đóng đập" button of the notification of [obj]. Main thread only. */
        fun closeOpenGate(obj: String?) {
            instance?.get()?.closeGate(obj)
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
