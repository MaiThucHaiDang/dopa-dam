package com.dang.dopadam.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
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
    // Bone is what you press; jade is left to the water and to what is switched on.
    primary = Tokens.Text,
    onPrimary = Tokens.Bg,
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

/** Barlow Condensed (SIL OFL): the lettering of road and plant signs, for titles and figures. */
val Signage = FontFamily(Font(R.font.barlow_condensed_semibold, FontWeight.SemiBold))

private fun sign(size: Int, line: Int) = TextStyle(fontFamily = Signage, fontSize = size.sp, lineHeight = line.sp, fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum")

private fun style(size: Int, line: Int, weight: FontWeight = FontWeight.Normal, spacing: Float = 0f) =
    TextStyle(fontFamily = BeVietnam, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight, letterSpacing = spacing.sp)

private val typography = Typography(
    displayLarge = sign(96, 96),
    displayMedium = sign(60, 64),
    displaySmall = sign(38, 43),
    headlineMedium = sign(38, 44),
    headlineSmall = sign(29, 34),
    titleLarge = sign(29, 34),
    titleMedium = sign(22, 27),
    titleSmall = style(15, 22, FontWeight.SemiBold),
    bodyLarge = style(16, 25),
    bodyMedium = style(15, 23),
    bodySmall = style(13, 20),
    labelLarge = style(15, 21, FontWeight.SemiBold),
    labelMedium = style(12, 16, FontWeight.SemiBold),
    labelSmall = style(11, 15, FontWeight.SemiBold),
)

private val shapes = Shapes(
    extraSmall = RoundedCornerShape(3.dp),
    small = RoundedCornerShape(4.dp),
    medium = RoundedCornerShape(5.dp),
    large = RoundedCornerShape(6.dp),
    extraLarge = RoundedCornerShape(6.dp),
)

/** An enamel sign on the wall: dark lettering on bone. */
object Enamel {
    val Plate = Tokens.Text
    val Ink = Color(0xFF14322B)
    val Muted = Color(0xFF45584E)
    val Faint = Color(0xFF55665B)
    val Line = Color(0xFFC6BEA6)
    val Jade = Color(0xFF0D6352)
    val JadeSoft = Color(0xFFBFE0CD)
    val Silt = Color(0xFFA13C1D)
}

@Composable
fun DopaTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = colors, typography = typography, shapes = shapes) {
        CompositionLocalProvider(LocalContentColor provides Tokens.Text, content = content)
    }
}
