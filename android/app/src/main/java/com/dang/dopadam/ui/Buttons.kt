// Material's buttons with the corners of this app: Material 3 fixes their pill shape outside the theme.
package com.dang.dopadam.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.dang.dopadam.ui.theme.Tokens
import androidx.compose.material3.Button as MaterialButton
import androidx.compose.material3.OutlinedButton as MaterialOutlinedButton
import androidx.compose.material3.TextButton as MaterialTextButton

val PlateShape = RoundedCornerShape(5.dp)

@Composable
fun Button(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) =
    MaterialButton(onClick = onClick, modifier = modifier, enabled = enabled, shape = PlateShape, content = content)

@Composable
fun OutlinedButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) =
    MaterialOutlinedButton(
        onClick = onClick, modifier = modifier, enabled = enabled, shape = PlateShape,
        border = BorderStroke(1.dp, if (enabled) Tokens.TextFaint else Tokens.Border), content = content,
    )

@Composable
fun TextButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) =
    MaterialTextButton(onClick = onClick, modifier = modifier, enabled = enabled, shape = PlateShape, colors = ButtonDefaults.textButtonColors(contentColor = Tokens.Accent), content = content)
