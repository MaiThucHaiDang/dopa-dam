package com.dang.dopadam.ui.theme

import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.dang.dopadam.R

private val colors = darkColorScheme(
    primary = Tokens.Accent,
    onPrimary = Tokens.AccentText,
    primaryContainer = Tokens.AccentSoft,
    onPrimaryContainer = Tokens.Text,
    secondary = Tokens.Accent,
    onSecondary = Tokens.AccentText,
    secondaryContainer = Tokens.AccentSoft,
    onSecondaryContainer = Tokens.Text,
    background = Tokens.Bg,
    onBackground = Tokens.Text,
    surface = Tokens.Bg,
    onSurface = Tokens.Text,
    surfaceVariant = Tokens.SurfaceRaised,
    onSurfaceVariant = Tokens.TextMuted,
    surfaceContainer = Tokens.Surface,
    surfaceContainerHigh = Tokens.SurfaceRaised,
    surfaceContainerHighest = Tokens.SurfaceRaised,
    surfaceContainerLow = Tokens.Surface,
    error = Tokens.Danger,
    onError = Tokens.AccentText,
    tertiary = Tokens.Power,
    onTertiary = Tokens.AccentText,
    outline = Tokens.Border,
    outlineVariant = Tokens.Border,
)

/** Be Vietnam Pro (SIL OFL, licence in shared/brand): drawn for Vietnamese, so stacked accents never collide. */
private val BeVietnam = FontFamily(
    Font(R.font.be_vietnam_regular, FontWeight.Normal),
    Font(R.font.be_vietnam_semibold, FontWeight.Medium),
    Font(R.font.be_vietnam_semibold, FontWeight.SemiBold),
    Font(R.font.be_vietnam_bold, FontWeight.Bold),
)

private fun style(size: Int, line: Int, weight: FontWeight = FontWeight.Normal, spacing: Float = 0f) =
    TextStyle(fontFamily = BeVietnam, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight, letterSpacing = spacing.sp)

private val typography = Typography(
    displayLarge = style(52, 60, FontWeight.Bold, -1f),
    displayMedium = style(42, 50, FontWeight.Bold, -0.8f),
    displaySmall = style(30, 39, FontWeight.Bold, -0.4f),
    headlineMedium = style(26, 34, FontWeight.Bold, -0.3f),
    headlineSmall = style(23, 31, FontWeight.Bold, -0.2f),
    titleLarge = style(20, 28, FontWeight.SemiBold),
    titleMedium = style(17, 25, FontWeight.SemiBold),
    titleSmall = style(15, 22, FontWeight.SemiBold),
    bodyLarge = style(16, 25),
    bodyMedium = style(15, 23),
    bodySmall = style(13, 20),
    labelLarge = style(15, 21, FontWeight.SemiBold),
    labelMedium = style(12, 16, FontWeight.SemiBold),
    labelSmall = style(11, 15, FontWeight.SemiBold),
)

@Composable
fun DopaTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = colors, typography = typography) {
        CompositionLocalProvider(LocalContentColor provides Tokens.Text, content = content)
    }
}
