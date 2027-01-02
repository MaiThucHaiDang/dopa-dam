package com.dang.dopadam

import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.Alignment
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import com.dang.dopadam.ui.PageMotion
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.PaddingValues
import androidx.navigation.NavBackStackEntry
import com.dang.dopadam.ui.TabExit
import com.dang.dopadam.ui.TabEnter
import com.dang.dopadam.ui.PushExit
import com.dang.dopadam.ui.PushEnter
import com.dang.dopadam.ui.PopExit
import com.dang.dopadam.ui.PopEnter
import com.dang.dopadam.ui.PageCard
import com.dang.dopadam.ui.EaseOut
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.background
import androidx.compose.animation.togetherWith
import androidx.compose.animation.scaleIn
import androidx.compose.animation.AnimatedContent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.dang.dopadam.sync.parseAuthCallback
import com.dang.dopadam.ui.AboutScreen
import com.dang.dopadam.ui.AccountPage
import com.dang.dopadam.ui.AccountSection
import com.dang.dopadam.ui.BadgesScreen
import com.dang.dopadam.ui.ConfirmWeakeningDialog
import com.dang.dopadam.ui.DataScreen
import com.dang.dopadam.ui.EffectsScreen
import com.dang.dopadam.ui.FocusScreen
import com.dang.dopadam.ui.FrictionScreen
import com.dang.dopadam.ui.GuardScreen
import com.dang.dopadam.ui.GuideScreen
import com.dang.dopadam.ui.HomeScreen
import com.dang.dopadam.ui.MainViewModel
import com.dang.dopadam.ui.MePage
import com.dang.dopadam.ui.MeScreen
import com.dang.dopadam.ui.OnboardingScreen
import com.dang.dopadam.ui.ScheduleScreen
import com.dang.dopadam.ui.StatsScreen
import com.dang.dopadam.service.CoverActivity
import com.dang.dopadam.service.UsageGuardService
import com.dang.dopadam.ui.TimeUp
import com.dang.dopadam.ui.TimeUpScreen
import com.dang.dopadam.ui.theme.DopaTheme
import com.dang.dopadam.ui.theme.Tokens
import kotlinx.coroutines.launch

private data class Tab(val route: String, val label: String)

private val TABS = listOf(
    Tab(MainActivity.ROUTE_OVERVIEW, "Đập"),
    Tab(MainActivity.ROUTE_APPS, "Canh giữ"),
    Tab(MainActivity.ROUTE_STUDY, "Tập trung"),
    Tab(MainActivity.ROUTE_STATS, "Thống kê"),
    Tab(MainActivity.ROUTE_SETTINGS, "Tôi"),
)

/** The tab a page opened from it belongs to, so the bar keeps showing where the user is. */
private fun tabOf(route: String?): String? = when {
    route == null -> null
    route == MainActivity.ROUTE_SCHEDULE -> MainActivity.ROUTE_STUDY
    route == MainActivity.ROUTE_GUIDE || route.startsWith("me/") -> MainActivity.ROUTE_SETTINGS
    route == MainActivity.ROUTE_SITES -> MainActivity.ROUTE_APPS
    else -> route
}

class MainActivity : ComponentActivity() {
    private val vm: MainViewModel by viewModels()
    private var requestedRoute by mutableStateOf<String?>(null)
    private var timeUp by mutableStateOf<TimeUp?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) requestedRoute = routeOf(intent)
        // Turning the phone upright after a film must not take the "Hết giờ" screen away.
        timeUp = if (savedInstanceState == null) timeUpOf(intent) else {
            savedInstanceState.getString(EXTRA_TIME_UP)?.let { TimeUp(it, savedInstanceState.getInt(EXTRA_MINUTES), savedInstanceState.getLong(EXTRA_TIME_UP_AT)) }
        }
        // Not after a rotation: the activity is recreated with the intent it already handled.
        if (savedInstanceState == null) handleAuthCallback(intent)
        val prefs = (application as DopaDamApp).repository.prefs
        // Someone who used the app before the introduction existed does not get it now.
        if (!prefs.onboarded && !prefs.onboarding && prefs.defaultsApplied) prefs.onboarded = true
        var introduced by mutableStateOf(prefs.onboarded || requestedRoute != null || timeUp != null)
        if (!introduced) prefs.onboarding = true
        setContent {
            DopaTheme {
                AnimatedContent(
                    Triple(timeUp, introduced, Unit),
                    transitionSpec = { fadeIn(tween(320, easing = EaseOut)) + scaleIn(tween(320, easing = EaseOut), initialScale = 0.97f) togetherWith fadeOut(tween(180)) },
                    modifier = Modifier.background(Tokens.Bg),
                    label = "screen",
                ) { (ended, ready) ->
                    when {
                        ended != null -> TimeUpScreen(ended, vm) { timeUp = null }
                        !ready -> OnboardingScreen(vm) { introduced = true }
                        else -> App(vm, requestedRoute) { requestedRoute = null }
                    }
                }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        timeUp?.let {
            outState.putString(EXTRA_TIME_UP, it.label)
            outState.putInt(EXTRA_MINUTES, it.minutes)
            outState.putLong(EXTRA_TIME_UP_AT, it.at)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        requestedRoute = routeOf(intent)
        timeUp = timeUpOf(intent)
        handleAuthCallback(intent)
    }

    private fun timeUpOf(intent: Intent?): TimeUp? {
        val label = intent?.getStringExtra(EXTRA_TIME_UP) ?: return null
        // Only a fresh one: the same intent comes back when the task is reopened from the recents screen.
        val at = intent.getLongExtra(EXTRA_TIME_UP_AT, 0)
        if (System.currentTimeMillis() - at !in 0..10_000) return null
        return TimeUp(label.take(60), intent.getIntExtra(EXTRA_MINUTES, 0), at)
    }

    override fun onResume() {
        super.onResume()
        // Also right after its permissions were given.
        UsageGuardService.sync(this)
    }

    override fun onStart() {
        super.onStart()
        // The guard keeps the process alive for days, so opening the app counts as a start too.
        val app = application as DopaDamApp
        app.appScope.launch { app.sync.refreshConfigOnStart() }
    }

    /** Only known routes: a web link can put extras on the intent too. */
    private fun routeOf(intent: Intent?): String? = intent?.getStringExtra(EXTRA_ROUTE)?.takeIf { it in ROUTES }

    /** dopadam://auth-callback from the browser after Google sign-in. */
    private fun handleAuthCallback(intent: Intent?) {
        val callback = parseAuthCallback(intent?.dataString ?: return) ?: return
        intent.data = null
        requestedRoute = MePage.ACCOUNT.route
        val app = application as DopaDamApp
        app.appScope.launch { app.sync.handleAuthCallback(callback) }
    }

    companion object {
        const val EXTRA_ROUTE = "route"
        const val ROUTE_OVERVIEW = "overview"
        const val ROUTE_STUDY = "study"
        const val ROUTE_STATS = "stats"
        const val ROUTE_APPS = "apps"
        const val ROUTE_SETTINGS = "settings"
        const val ROUTE_GUIDE = "guide"
        const val ROUTE_SITES = "sites"
        const val ROUTE_SCHEDULE = "schedule"
        private const val EXTRA_TIME_UP = "timeUp"
        private const val EXTRA_TIME_UP_AT = "timeUpAt"
        private const val EXTRA_MINUTES = "minutes"

        /** Opens the "Hết giờ" screen for a visit of [minutes] to [label]. */
        fun timeUp(context: Context, label: String, minutes: Int): Intent = Intent(context, MainActivity::class.java)
            .addFlags(CoverActivity.QUIETLY or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(EXTRA_TIME_UP, label)
            .putExtra(EXTRA_TIME_UP_AT, System.currentTimeMillis())
            .putExtra(EXTRA_MINUTES, minutes)
        private val ROUTES = setOf(ROUTE_OVERVIEW, ROUTE_STUDY, ROUTE_STATS, ROUTE_APPS, ROUTE_SETTINGS, ROUTE_GUIDE, ROUTE_SITES, ROUTE_SCHEDULE) +
            MePage.entries.map { it.route }
    }
}

/** A tab always opens on its first page, whatever was open in it before. */
private fun NavHostController.goTab(route: String) {
    if (route == MainActivity.ROUTE_OVERVIEW && popBackStack(route, inclusive = false)) return
    navigate(route) {
        popUpTo(MainActivity.ROUTE_OVERVIEW)
        launchSingleTop = true
    }
}

@Composable
private fun App(vm: MainViewModel, requestedRoute: String?, onRouteHandled: () -> Unit) {
    val nav = rememberNavController()
    val snackbar = remember { SnackbarHostState() }
    val message by vm.message.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val backStack by nav.currentBackStackEntryAsState()
    val current = backStack?.destination?.route

    LaunchedEffect(requestedRoute) {
        if (requestedRoute != null) {
            // Sign-in comes back to the account page, not to the menu above it.
            if (TABS.any { it.route == requestedRoute }) nav.goTab(requestedRoute) else nav.navigate(requestedRoute) { launchSingleTop = true }
            onRouteHandled()
        }
    }
    LaunchedEffect(message) {
        message?.let {
            snackbar.showSnackbar(it)
            vm.dismissMessage()
        }
    }

    Scaffold(
        containerColor = Tokens.Bg,
        contentWindowInsets = WindowInsets(0),
        snackbarHost = { SnackbarHost(snackbar) },
        bottomBar = {
            Row(Modifier.fillMaxWidth().background(Color(0xFF0B211D)).navigationBarsPadding().height(56.dp).selectableGroup()) {
                for (tab in TABS) {
                    val selected = tabOf(current) == tab.route
                    // The tab you are on: an enamel plate.
                    Box(
                        Modifier.weight(1f).fillMaxHeight().background(if (selected) Tokens.Text else Color.Transparent)
                            .selectable(selected = selected, role = Role.Tab) { nav.goTab(tab.route) },
                        contentAlignment = Alignment.Center,
                    ) {
                        // Five labels share the width: their size does not follow the phone's text size.
                        Text(
                            tab.label, maxLines = 1, softWrap = false, color = if (selected) Tokens.Bg else Tokens.Text,
                            style = MaterialTheme.typography.titleMedium, fontSize = with(LocalDensity.current) { 18.dp.toSp() },
                        )
                    }
                }
            }
        },
    ) { padding ->
        // One tap, one step: only the page on top may move on. A page on its way out no longer answers, so a second
        // fast tap neither pops the last page nor opens the same one twice.
        fun NavBackStackEntry.back() {
            if (this == nav.currentBackStackEntry && nav.previousBackStackEntry != null) nav.popBackStack()
        }
        fun NavBackStackEntry.open(route: String) {
            if (this == nav.currentBackStackEntry) nav.navigate(route)
        }
        val bar = PaddingValues(bottom = padding.calculateBottomPadding())
        val bottom = Modifier.padding(bar).consumeWindowInsets(bar).imePadding()
        fun isTab(route: String?) = TABS.any { it.route == route }
        // Darker than a page, so a page that shrinks on the way back stands out from what is behind it.
        NavHost(
            nav, startDestination = MainActivity.ROUTE_OVERVIEW, modifier = bottom.background(Color(0xFF030A0E)),
            enterTransition = { if (isTab(targetState.destination.route)) TabEnter else PushEnter },
            exitTransition = { PageMotion.back = false; if (isTab(targetState.destination.route)) TabExit else PushExit },
            popEnterTransition = { PopEnter },
            popExitTransition = { PageMotion.back = true; PopExit },
        ) {
            composable(MainActivity.ROUTE_OVERVIEW) { entry ->
                // The only page that draws behind the status bar: its sky goes up to the edge.
                PageCard(underStatusBar = true) {
                    HomeScreen(
                        vm,
                        openGuide = { entry.open(MainActivity.ROUTE_GUIDE) },
                        openFocus = { nav.goTab(MainActivity.ROUTE_STUDY) },
                        openBadges = { entry.open(MePage.BADGES.route) },
                    )
                }
            }
            composable(MainActivity.ROUTE_APPS) { entry -> PageCard { GuardScreen(vm) } }
            composable(MainActivity.ROUTE_SITES) { entry -> PageCard { GuardScreen(vm, first = 1) } }
            composable(MainActivity.ROUTE_STUDY) { entry -> PageCard { FocusScreen(vm) { entry.open(MainActivity.ROUTE_SCHEDULE) } } }
            composable(MainActivity.ROUTE_SCHEDULE) { entry -> PageCard { ScheduleScreen(vm, { entry.back() }) } }
            composable(MainActivity.ROUTE_STATS) { entry -> PageCard { StatsScreen(vm) } }
            composable(MainActivity.ROUTE_SETTINGS) { entry -> PageCard { MeScreen(vm) { entry.open(it.route) } } }
            composable(MePage.BADGES.route) { entry -> PageCard { BadgesScreen(vm, { entry.back() }) } }
            composable(MePage.ACCOUNT.route) { entry -> PageCard { AccountPage({ entry.back() }) { AccountSection(vm) } } }
            composable(MePage.FRICTION.route) { entry -> PageCard { FrictionScreen(vm, { entry.back() }) } }
            composable(MePage.EFFECTS.route) { entry -> PageCard { EffectsScreen({ entry.back() }) } }
            composable(MePage.GUIDE.route) { entry -> PageCard { GuideScreen(openSites = { entry.open(MainActivity.ROUTE_SITES) }, onBack = { entry.back() }) } }
            composable(MePage.DATA.route) { entry -> PageCard { DataScreen(vm, { entry.back() }) } }
            composable(MePage.ABOUT.route) { entry -> PageCard { AboutScreen({ entry.back() }) } }
        }
    }

    pending?.let { p -> ConfirmWeakeningDialog(p.action, onConfirm = vm::confirmPending, onCancel = vm::cancelPending) }
}
