package com.dang.dopadam.ui

import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.animation.core.spring
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.dang.dopadam.core.CONFIRM_PHRASE
import com.dang.dopadam.core.CONFIRM_WAIT_SECONDS
import com.dang.dopadam.core.isConfirmPhrase
import com.dang.dopadam.ui.theme.Tokens
import kotlinx.coroutines.delay

private val CardShape = RoundedCornerShape(22.dp)

/** A block of related things. Give it no title when its content says what it is. */
@Composable
fun SectionCard(title: String?, modifier: Modifier = Modifier, color: Color = Tokens.Surface, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .fillMaxWidth()
            .clip(CardShape)
            .background(color)
            .border(1.dp, Tokens.Border.copy(alpha = 0.7f), CardShape)
            .animateContentSize(tween(260, easing = EaseOut))
            .padding(horizontal = 18.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (title != null) Text(title, style = MaterialTheme.typography.titleMedium)
        content()
    }
}

@Composable
fun Muted(text: String, modifier: Modifier = Modifier) {
    Text(text, color = Tokens.TextMuted, style = MaterialTheme.typography.bodySmall, modifier = modifier)
}

/** A tab's page: big title, one line of help at most, scrolls. */
@Composable
fun TabPage(title: String, subtitle: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp).padding(top = 14.dp, bottom = 26.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Column {
            Text(title, style = MaterialTheme.typography.headlineMedium)
            if (subtitle != null) Text(subtitle, color = Tokens.TextMuted, style = MaterialTheme.typography.bodyMedium)
        }
        content()
    }
}

/** A page opened from a tab, with a way back. */
@Composable
fun SubPage(title: String, onBack: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 6.dp, end = 18.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(DamIcons.Back, contentDescription = "Quay lại") }
            Text(title, style = MaterialTheme.typography.titleLarge)
        }
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp).padding(top = 10.dp, bottom = 26.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            content = content,
        )
    }
}

/** Two or three views of one tab. */
@Composable
fun Segments(options: List<String>, selected: Int, modifier: Modifier = Modifier, onSelect: (Int) -> Unit) {
    val shape = RoundedCornerShape(16.dp)
    BoxWithConstraints(modifier.fillMaxWidth().height(48.dp).clip(shape).background(Tokens.Surface).border(1.dp, Tokens.Border.copy(alpha = 0.7f), shape).padding(4.dp)) {
        val cell = maxWidth / options.size
        // The segments share the width: their text grows with the phone's text size only a little.
        val fontSize = with(LocalDensity.current) { (14.dp * fontScale.coerceAtMost(1.15f)).toSp() }
        val x by animateDpAsState(cell * selected, spring(dampingRatio = 0.9f, stiffness = 520f), label = "segment")
        Box(Modifier.offset { IntOffset(x.roundToPx(), 0) }.width(cell).fillMaxHeight().clip(RoundedCornerShape(12.dp)).background(Tokens.AccentSoft))
        Row(Modifier.fillMaxSize()) {
            options.forEachIndexed { i, text ->
                Box(
                    Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(12.dp))
                        .selectable(selected = i == selected, role = Role.Tab, onClick = { onSelect(i) }),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(text, color = if (i == selected) Tokens.Accent else Tokens.TextMuted, style = MaterialTheme.typography.labelLarge, fontSize = fontSize, maxLines = 1)
                }
            }
        }
    }
}

/** A row of the "Tôi" tab: icon, title, current value, arrow. */
@Composable
fun MenuRow(icon: ImageVector, title: String, detail: String? = null, warn: Boolean = false, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().softClickable(onClick = onClick).padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(Modifier.size(42.dp).clip(RoundedCornerShape(13.dp)).background(if (warn) Tokens.DangerSoft else Tokens.AccentSoft), contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = null, tint = if (warn) Tokens.Danger else Tokens.Accent, modifier = Modifier.size(22.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            if (detail != null) Text(detail, color = if (warn) Tokens.Danger else Tokens.TextMuted, style = MaterialTheme.typography.bodySmall)
        }
        Icon(DamIcons.Next, contentDescription = null, tint = Tokens.TextFaint, modifier = Modifier.size(18.dp))
    }
}

@Composable
fun SwitchRow(title: String, detail: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().toggleable(value = checked, role = Role.Switch, onValueChange = onChange),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            Muted(detail)
        }
        Switch(checked = checked, onCheckedChange = null)
    }
}

/** The one main thing to press on a page. */
@Composable
fun BigButton(text: String, modifier: Modifier = Modifier, color: Color = Tokens.Accent, enabled: Boolean = true, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    Button(
        onClick = onClick,
        enabled = enabled,
        interactionSource = source,
        modifier = modifier.fillMaxWidth().height(56.dp).pressScale(source),
        shape = RoundedCornerShape(18.dp),
        colors = ButtonDefaults.buttonColors(containerColor = color, contentColor = Tokens.AccentText),
    ) { Text(text, style = MaterialTheme.typography.titleMedium) }
}

/** A water-filled bar. */
@Composable
fun LevelBar(level: Float, modifier: Modifier = Modifier, color: Color = Tokens.Accent) {
    val shown by animateFloatAsState(level.coerceIn(0f, 1f), tween(800, easing = EaseOut), label = "bar")
    Box(modifier.fillMaxWidth().height(9.dp).clip(RoundedCornerShape(5.dp)).background(Tokens.SurfaceRaised)) {
        Box(Modifier.fillMaxHeight().fillMaxWidth(shown).clip(RoundedCornerShape(5.dp)).background(color))
    }
}

/** FR14: wait 60 seconds, then type the sentence, before a change that weakens protection goes through. */
@Composable
fun ConfirmWeakeningDialog(action: String, onConfirm: () -> Unit, onCancel: () -> Unit) {
    var remaining by remember { mutableIntStateOf(CONFIRM_WAIT_SECONDS) }
    var typed by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        while (remaining > 0) {
            delay(1000)
            remaining--
        }
    }
    AlertDialog(
        onDismissRequest = onCancel,
        title = { Text("Thay đổi này làm yếu bảo vệ") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(Tokens.SpaceSm)) {
                Text(action)
                Muted(if (remaining > 0) "Chờ $remaining giây rồi mới gõ được câu xác nhận." else "Bây giờ có thể gõ câu xác nhận.")
                Muted("Gõ chính xác: $CONFIRM_PHRASE")
                OutlinedTextField(
                    value = typed,
                    onValueChange = { typed = it },
                    enabled = remaining <= 0,
                    singleLine = true,
                    placeholder = { Text(CONFIRM_PHRASE) },
                )
            }
        },
        confirmButton = {
            Button(onClick = onCancel) { Text("Giữ nguyên bảo vệ") }
        },
        dismissButton = {
            TextButton(onClick = onConfirm, enabled = remaining <= 0 && isConfirmPhrase(typed)) { Text("Xác nhận") }
        },
        containerColor = Tokens.Surface,
    )
}
