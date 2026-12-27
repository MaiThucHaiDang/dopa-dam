package com.dang.dopadam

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
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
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
import androidx.compose.ui.graphics.vector.ImageVector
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
import com.dang.dopadam.ui.DamIcons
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
import com.dang.dopadam.ui.TimeUp
import com.dang.dopadam.ui.TimeUpScreen
import com.dang.dopadam.ui.theme.DopaTheme
import com.dang.dopadam.ui.theme.Tokens
import kotlinx.coroutines.launch

private data class Tab(val route: String, val label: String, val icon: ImageVector)

private val TABS = listOf(
    Tab(MainActivity.ROUTE_OVERVIEW, "Đập", DamIcons.Dam),
    Tab(MainActivity.ROUTE_APPS, "Canh giữ", DamIcons.Wall),
    Tab(MainActivity.ROUTE_STUDY, "Tập trung", DamIcons.Turbine),
    Tab(MainActivity.ROUTE_STATS, "Thống kê", DamIcons.Chart),
    Tab(MainActivity.ROUTE_SETTINGS, "Tôi", DamIcons.Person),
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
        requestedRoute = routeOf(intent)
        if (savedInstanceState == null) timeUp = timeUpOf(intent)
        // Not after a rotation: the activity is recreated with the intent it already handled.
        if (savedInstanceState == null) handleAuthCallback(intent)
        val prefs = (application as DopaDamApp).repository.prefs
        // Someone who used the app before the introduction existed does not get it now.
        if (!prefs.onboarded && !prefs.onboarding && prefs.defaultsApplied) prefs.onboarded = true
        var introduced by mutableStateOf(prefs.onboarded || requestedRoute != null || timeUp != null)
        if (!introduced) prefs.onboarding = true
        setContent {
            DopaTheme {
                val ended = timeUp
                when {
                    ended != null -> TimeUpScreen(ended, vm) { timeUp = null }
                    !introduced -> OnboardingScreen(vm) { introduced = true }
                    else -> App(vm, requestedRoute) { requestedRoute = null }
                }
            }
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
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NO_ANIMATION)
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
            NavigationBar(containerColor = Tokens.Surface) {
                for (tab in TABS) {
                    val selected = tabOf(current) == tab.route
                    NavigationBarItem(
                        selected = selected,
                        onClick = { nav.goTab(tab.route) },
                        icon = { Icon(tab.icon, contentDescription = null, modifier = Modifier.size(24.dp)) },
                        // Five labels share the width: their size does not follow the phone's text size.
                        label = { Text(tab.label, maxLines = 1, softWrap = false, fontSize = with(LocalDensity.current) { 11.5.dp.toSp() }) },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = Tokens.Accent, selectedTextColor = Tokens.Text, indicatorColor = Tokens.AccentSoft,
                            unselectedIconColor = Tokens.TextMuted, unselectedTextColor = Tokens.TextMuted,
                        ),
                    )
                }
            }
        },
    ) { padding ->
        val back: () -> Unit = { nav.popBackStack() }
        val bottom = Modifier.padding(bottom = padding.calculateBottomPadding())
        // Only the first tab draws behind the status bar: its sky goes up to the edge.
        @Composable
        fun Page(content: @Composable () -> Unit) = Box(Modifier.statusBarsPadding()) { content() }
        NavHost(
            nav, startDestination = MainActivity.ROUTE_OVERVIEW, modifier = bottom,
            enterTransition = { fadeIn(tween(180)) }, exitTransition = { fadeOut(tween(120)) },
        ) {
            composable(MainActivity.ROUTE_OVERVIEW) {
                HomeScreen(
                    vm,
                    openGuide = { nav.navigate(MainActivity.ROUTE_GUIDE) },
                    openFocus = { nav.goTab(MainActivity.ROUTE_STUDY) },
                    openBadges = { nav.navigate(MePage.BADGES.route) },
                )
            }
            composable(MainActivity.ROUTE_APPS) { Page { GuardScreen(vm) } }
            composable(MainActivity.ROUTE_SITES) { Page { GuardScreen(vm, first = 1) } }
            composable(MainActivity.ROUTE_STUDY) { Page { FocusScreen(vm) { nav.navigate(MainActivity.ROUTE_SCHEDULE) } } }
            composable(MainActivity.ROUTE_SCHEDULE) { Page { ScheduleScreen(vm, back) } }
            composable(MainActivity.ROUTE_STATS) { Page { StatsScreen(vm) } }
            composable(MainActivity.ROUTE_SETTINGS) { Page { MeScreen(vm) { nav.navigate(it.route) } } }
            composable(MePage.BADGES.route) { Page { BadgesScreen(vm, back) } }
            composable(MePage.ACCOUNT.route) { Page { AccountPage(back) { AccountSection(vm) } } }
            composable(MePage.FRICTION.route) { Page { FrictionScreen(vm, back) } }
            composable(MePage.EFFECTS.route) { Page { EffectsScreen(back) } }
            composable(MePage.GUIDE.route) { Page { GuideScreen(openSites = { nav.navigate(MainActivity.ROUTE_SITES) }, onBack = back) } }
            composable(MePage.DATA.route) { Page { DataScreen(vm, back) } }
            composable(MePage.ABOUT.route) { Page { AboutScreen(back) } }
        }
    }

    pending?.let { p -> ConfirmWeakeningDialog(p.action, onConfirm = vm::confirmPending, onCancel = vm::cancelPending) }
}
