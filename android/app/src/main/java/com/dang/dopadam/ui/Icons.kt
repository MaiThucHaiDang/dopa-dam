// The app's own icons, 24 x 24, one stroke weight, so the tab bar speaks the same language as the scenes.
package com.dang.dopadam.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

private fun icon(name: String, vararg strokes: String, fill: String? = null): ImageVector =
    ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f).apply {
        if (fill != null) addPath(addPathNodes(fill), fill = SolidColor(Color.Black))
        for (d in strokes) {
            addPath(
                addPathNodes(d), stroke = SolidColor(Color.Black), strokeLineWidth = 1.8f,
                strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
            )
        }
    }.build()

object DamIcons {
    val Back = icon("back", "M14.5 5.500L8 12l6.5 6.5")
    val Next = icon("next", "M9.5 5.500L16 12l-6.5 6.5")
}
