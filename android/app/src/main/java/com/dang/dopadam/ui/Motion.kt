// How pages and controls move. One idea throughout: things leave quickly and come to rest softly, nothing bounces,
// and everything can be interrupted. Only position, scale and opacity change, so no frame needs a new layout.
package com.dang.dopadam.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedContentScope
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDp
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.animateIntAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.dang.dopadam.ui.theme.Tokens

/** Fast start, long soft landing. */
val EaseOut = CubicBezierEasing(0.23f, 1f, 0.32f, 1f)

// ---- Pages ------------------------------------------------------------------------------------

/** Between tabs: the old page is gone before the new one is really there, so they never mix. */
val TabEnter: EnterTransition = fadeIn(tween(220, delayMillis = 50, easing = EaseOut)) + scaleIn(tween(260, delayMillis = 50, easing = EaseOut), initialScale = 0.985f)
val TabExit: ExitTransition = fadeOut(tween(90))

/** Into a sub-page: it comes a little from the right while the page below steps back. */
val PushEnter: EnterTransition = slideInHorizontally(tween(300, easing = EaseOut)) { it / 9 } + fadeIn(tween(200))
val PushExit: ExitTransition = scaleOut(tween(300, easing = EaseOut), targetScale = 0.96f) + fadeOut(tween(200))

/**
 * Back, by button or by a swipe from the edge. The system moves this animation with the finger: the page shrinks,
 * gets round corners and turns see-through, and the page it goes back to grows into place behind it. Even curves,
 * because the finger already gives the speed. The fade comes late, so the words of the two pages never mix for long.
 */
private const val POP_MS = 320
val PopExit: ExitTransition = scaleOut(tween(POP_MS, easing = LinearEasing), targetScale = 0.8f, transformOrigin = TransformOrigin(0.72f, 0.5f)) +
    fadeOut(tween(POP_MS, easing = CubicBezierEasing(0.7f, 0f, 0.95f, 0.4f)))
val PopEnter: EnterTransition = scaleIn(tween(POP_MS, easing = EaseOut), initialScale = 0.94f) + fadeIn(tween(POP_MS, easing = EaseOut), initialAlpha = 0.3f)

/** A page of the navigation: an opaque card, so what is behind it shows only when it shrinks. */
@Composable
fun AnimatedContentScope.PageCard(underStatusBar: Boolean = false, content: @Composable () -> Unit) {
    val corner by transition.animateDp({ tween(POP_MS, easing = LinearEasing) }, label = "corner") { if (it == EnterExitState.PostExit) 40.dp else 0.dp }
    Box(
        Modifier
            .fillMaxSize()
            .graphicsLayer {
                if (corner > 0.dp) {
                    shape = RoundedCornerShape(corner)
                    clip = true
                }
            }
            .background(Tokens.Bg)
            .drawWithContent {
                drawContent()
                // A fine edge, so the shrinking page reads as a card and not as a smudge.
                if (corner > 0.dp) drawRoundRect(Tokens.Accent.copy(alpha = 0.35f * (corner / 40.dp)), cornerRadius = CornerRadius(corner.toPx()), style = Stroke(1.5.dp.toPx()))
            }
            .then(if (underStatusBar) Modifier else Modifier.statusBarsPadding()),
    ) { content() }
}

/** The views of one tab: a short step in the direction of the choice. */
@Composable
fun SegmentContent(view: Int, content: @Composable (Int) -> Unit) {
    AnimatedContent(
        view,
        transitionSpec = {
            val dir = if (targetState > initialState) 1 else -1
            (slideInHorizontally(tween(280, easing = EaseOut)) { it / 14 * dir } + fadeIn(tween(200, delayMillis = 40)))
                .togetherWith(fadeOut(tween(90)))
                .using(SizeTransform(clip = false) { _, _ -> tween(0) })
        },
        label = "segment",
    ) { content(it) }
}

// ---- Controls ---------------------------------------------------------------------------------

private val Press = spring<Float>(dampingRatio = Spring.DampingRatioNoBouncy, stiffness = 900f)

/** Gives a little under the finger. */
fun Modifier.pressScale(source: InteractionSource, to: Float = 0.97f): Modifier = composed {
    val pressed by source.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) to else 1f, Press, label = "press")
    graphicsLayer {
        scaleX = scale
        scaleY = scale
    }
}

/** [clickable] that gives a little under the finger. Put it before clip and background. */
fun Modifier.softClickable(enabled: Boolean = true, role: Role? = Role.Button, onClick: () -> Unit): Modifier = composed {
    val source = remember { MutableInteractionSource() }
    pressScale(source).clickable(source, ripple(), enabled = enabled, role = role, onClick = onClick)
}

/** A figure that counts to its new value instead of jumping. */
@Composable
fun rememberCounting(value: Int): Int {
    val shown by animateIntAsState(value, tween(600, easing = EaseOut), label = "count")
    return shown
}
