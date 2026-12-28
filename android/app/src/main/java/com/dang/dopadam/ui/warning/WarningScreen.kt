package com.dang.dopadam.ui.warning

import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.foundation.layout.heightIn
import com.dang.dopadam.ui.pressScale
import com.dang.dopadam.ui.EaseOut
import androidx.compose.material3.ripple
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.animation.togetherWith
import androidx.compose.animation.fadeOut
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.dang.dopadam.logic.warningLine
import com.dang.dopadam.ui.dam.Mood
import com.dang.dopadam.ui.dam.Opening
import com.dang.dopadam.ui.dam.WallStage
import com.dang.dopadam.ui.dam.rememberMotionAllowed
import com.dang.dopadam.ui.theme.Tokens
import kotlinx.coroutines.delay

data class WarningUiState(
    val appLabel: String,
    val countThisHour: Int,
    val lockSeconds: Int,
    val allowOptions: List<Int>,
    val usedMinutes: Double,
    val budgetMinutes: Int,
    val studyLabel: String?,
    val studyMinutesLeft: Int?,
    val activities: List<String>,
    /** The wait is one level longer because this is a risk window (see core/Risk.kt). */
    val riskRaised: Boolean = false,
    val error: String? = null,
    /** Picks the line on the wall; the same for as long as this warning is up. */
    val seed: Int = 0,
    /** "Làm việc khác" still earns something today (it is capped). */
    val alternativePays: Boolean = true,
)

interface WarningActions {
    fun exit()
    fun enter(minutes: Int)
    fun alternative(activity: String, minutes: Int)
}

const val RISK_RAISED_LINE = "Đây là khung giờ bạn hay mở giải trí nên thời gian chờ dài hơn một cấp."

private enum class Step { CHOICE, GATE, ALTERNATIVE }

private val Slab = RoundedCornerShape(24.dp)

/** A smooth slab set into the wall: dark enough that text on it never fights with the stones. */
@Composable
private fun SlabColumn(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .clip(Slab)
            .background(Color(0xF007151D))
            .border(1.5.dp, Tokens.StoneLight.copy(alpha = 0.4f), Slab)
            .padding(horizontal = 20.dp, vertical = 18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        content = content,
    )
}

/**
 * The wall in front of an app. Thoát is big and works from the first frame, before the stones have landed; Vào is
 * small, locked, and touch only. [opening] is set when the wall is on its way out.
 */
@Composable
fun WarningScreen(state: WarningUiState?, actions: WarningActions, opening: Opening? = null) {
    var step by remember { mutableStateOf(Step.CHOICE) }
    var remaining by remember { mutableIntStateOf(-1) }
    LaunchedEffect(state?.lockSeconds) {
        remaining = state?.lockSeconds ?: return@LaunchedEffect
        while (remaining > 0) {
            delay(1000)
            remaining--
        }
    }
    val fade by animateFloatAsState(if (opening != null) 0f else 1f, tween(110), label = "content")
    Box(Modifier.fillMaxSize()) {
        WallStage(opening, breath = remaining > 0, mood = Mood.STERN)
        BoxWithConstraints(
            Modifier
                .fillMaxSize()
                .graphicsLayer { alpha = fade }
                .safeDrawingPadding()
                .padding(horizontal = 18.dp, vertical = 14.dp),
        ) {
            val wide = maxWidth > maxHeight
            val room = maxHeight
            if (wide) {
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxSize()) {
                    Box(Modifier.weight(1f).verticalScroll(rememberScrollState())) { Plaque(state, step, remaining, actions) { step = it } }
                    Buttons(state, step, remaining, actions, Modifier.widthIn(max = 300.dp).weight(1f, fill = false)) { step = it }
                }
            } else {
                Column(Modifier.fillMaxSize()) {
                    // The guard stands on the right.
                    Box(Modifier.fillMaxWidth(0.62f)) { Status(state) }
                    // The crest and the guard are up here.
                    Spacer(Modifier.height(room * 0.17f))
                    Box(Modifier.weight(1f).verticalScroll(rememberScrollState()), contentAlignment = Alignment.TopCenter) {
                        Plaque(state, step, remaining, actions) { step = it }
                    }
                    Spacer(Modifier.height(12.dp))
                    Buttons(state, step, remaining, actions, Modifier.fillMaxWidth()) { step = it }
                }
            }
        }
    }
}

@Composable
private fun Status(state: WarningUiState?) {
    if (state == null) return
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text("Lần thứ ${state.countThisHour} trong 60 phút", style = MaterialTheme.typography.titleSmall)
        val used = state.usedMinutes.toInt()
        Text(
            if (state.budgetMinutes > 0) "Hôm nay $used / ${state.budgetMinutes} phút" else "Hôm nay $used phút giải trí",
            color = Tokens.TextMuted,
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

@Composable
private fun Plaque(state: WarningUiState?, step: Step, remaining: Int, actions: WarningActions, go: (Step) -> Unit) {
    AnimatedVisibility(state != null, enter = fadeIn(tween(220, delayMillis = if (rememberMotionAllowed()) 380 else 0)) + slideInVertically(tween(260, 380)) { -it / 8 }) {
        if (state == null) return@AnimatedVisibility
        SlabColumn(Modifier.fillMaxWidth()) {
            AnimatedContent(
                step,
                transitionSpec = {
                    (fadeIn(tween(200, delayMillis = 60)) + slideInVertically(tween(260, easing = EaseOut)) { it / 16 })
                        .togetherWith(fadeOut(tween(80)))
                        .using(SizeTransform(clip = false) { _, _ -> tween(260, easing = EaseOut) })
                },
                label = "step",
            ) { shown -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { when (shown) {
                Step.CHOICE -> {
                    Text(
                        buildAnnotatedString {
                            append("Bạn mở ")
                            withStyle(SpanStyle(color = Tokens.Accent)) { append(state.appLabel) }
                            append(" để làm gì?")
                        },
                        style = MaterialTheme.typography.displaySmall,
                    )
                    Text(
                        warningLine(state.countThisHour, state.studyLabel != null, state.budgetMinutes > 0 && state.usedMinutes >= state.budgetMinutes, state.seed),
                        color = Tokens.TextMuted,
                        style = MaterialTheme.typography.bodyLarge,
                    )
                    if (state.studyLabel != null) {
                        Text(
                            "Đang học: ${state.studyLabel}" + (state.studyMinutesLeft?.let { " · còn $it phút" } ?: ""),
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(Tokens.AccentSoft).padding(horizontal = 12.dp, vertical = 6.dp),
                        )
                    }
                    if (state.riskRaised) Text(RISK_RAISED_LINE, color = Tokens.Power, style = MaterialTheme.typography.bodySmall)
                    if (remaining > 0) Breath()
                }
                Step.GATE -> {
                    Text("Mở cửa xả bao lâu?", style = MaterialTheme.typography.headlineSmall)
                    Text("Hết giờ là đập vỡ, không gia hạn.", color = Tokens.TextMuted, style = MaterialTheme.typography.bodyMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        for (minutes in state.allowOptions) {
                            Block("$minutes phút", Modifier.weight(1f).focusProperties { canFocus = false }) { actions.enter(minutes) }
                        }
                    }
                }
                Step.ALTERNATIVE -> Alternative(state, actions, go)
            } } }
            state.error?.let { Text(it, color = Tokens.Danger, style = MaterialTheme.typography.bodyMedium) }
        }
    }
}

/** Four seconds in, four seconds out, with the lake behind the wall. */
@Composable
private fun Breath() {
    var out by remember { mutableStateOf(true) }
    LaunchedEffect(Unit) {
        while (true) {
            out = !out
            delay(4000)
        }
    }
    val grow by animateFloatAsState(if (out) 0.25f else 1f, tween(3900, easing = LinearEasing), label = "breath")
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(
            Modifier.height(34.dp).widthIn(min = 34.dp).drawBehind {
                drawCircle(Tokens.Accent.copy(alpha = 0.18f), size.minDimension / 2)
                drawCircle(Tokens.Accent, size.minDimension / 2 * grow)
            },
        )
        Text(if (out) "Thở ra…" else "Hít vào…", color = Tokens.TextMuted, style = MaterialTheme.typography.bodyLarge)
    }
}

/** A flat block to press; not a Material button, so all three on the wall look cut from the same stone. */
@Composable
private fun Block(
    text: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    color: Color = Tokens.SurfaceRaised,
    textColor: Color = Tokens.Text,
    fill: Float = 0f,
    onClick: () -> Unit,
) {
    val shape = RoundedCornerShape(16.dp)
    val source = remember { MutableInteractionSource() }
    val shown by animateFloatAsState(fill, tween(900, easing = LinearEasing), label = "gate")
    Box(
        modifier
            .heightIn(min = 54.dp)
            .pressScale(source)
            .clip(shape)
            .background(color)
            .drawBehind { if (shown > 0f) drawRect(Color(0xFF14607F), Offset(0f, size.height * (1 - shown)), Size(size.width, size.height * shown)) }
            .border(1.dp, Tokens.StoneLight.copy(alpha = 0.35f), shape)
            .clickable(source, ripple(), enabled = enabled, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, color = if (enabled) textColor else Tokens.TextFaint, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center, modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp))
    }
}

@Composable
private fun Buttons(state: WarningUiState?, step: Step, remaining: Int, actions: WarningActions, modifier: Modifier, go: (Step) -> Unit) {
    val exitSource = remember { MutableInteractionSource() }
    SlabColumn(modifier) {
        Box(
            Modifier
                .fillMaxWidth()
                .height(68.dp)
                .pressScale(exitSource)
                .clip(RoundedCornerShape(18.dp))
                .background(Tokens.Accent)
                .clickable(exitSource, ripple(), role = Role.Button, onClick = actions::exit),
            contentAlignment = Alignment.Center,
        ) {
            Text("Thoát", color = Tokens.AccentText, style = MaterialTheme.typography.headlineSmall)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (step == Step.CHOICE) {
                Block("Làm việc khác", Modifier.weight(1.35f), enabled = state != null) { go(Step.ALTERNATIVE) }
            } else {
                Block("Quay lại", Modifier.weight(1.35f)) { go(Step.CHOICE) }
            }
            // The gate fills while the wait runs. Keyboard focus can never reach it: only a touch opens it.
            val wait = state?.lockSeconds ?: 0
            Block(
                if (remaining == 0) "Vào" else if (remaining > 0) "Vào ($remaining)" else "Vào",
                Modifier.weight(1f).focusProperties { canFocus = false },
                enabled = remaining == 0 && step != Step.GATE,
                fill = if (wait > 0 && remaining >= 0) 1f - remaining.toFloat() / wait else 0f,
            ) { go(Step.GATE) }
        }
        // Room is short on small screens and with large text; the hint is the first thing to go.
        if (LocalConfiguration.current.screenHeightDp >= 700) Text("Nút quay lại của máy cũng là Thoát", color = Tokens.TextFaint, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun Alternative(state: WarningUiState, actions: WarningActions, go: (Step) -> Unit) {
    var activity by remember { mutableStateOf(state.activities.first()) }
    var minutes by remember { mutableIntStateOf(5) }
    Text("Làm gì thay vào đó?", style = MaterialTheme.typography.headlineSmall)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (name in state.activities) {
            val on = name == activity
            Block(name, Modifier.fillMaxWidth(), color = if (on) Tokens.AccentSoft else Tokens.SurfaceRaised, textColor = if (on) Tokens.Accent else Tokens.Text) { activity = name }
        }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Block("−", Modifier.weight(1f).semantics { contentDescription = "Bớt một phút" }) { if (minutes > 2) minutes-- }
        Text("$minutes phút", style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center, modifier = Modifier.weight(1.4f))
        Block("+", Modifier.weight(1f).semantics { contentDescription = "Thêm một phút" }) { if (minutes < 10) minutes++ }
    }
    Block(if (state.alternativePays) "Bắt đầu · thưởng 2 kWh" else "Bắt đầu", Modifier.fillMaxWidth(), color = Tokens.Power, textColor = Tokens.AccentText) { actions.alternative(activity, minutes) }
}
