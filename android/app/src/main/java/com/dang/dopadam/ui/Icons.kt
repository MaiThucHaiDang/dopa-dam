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
    val Dam = icon("dam", "M12 4h3.5c.3 6 1.6 11 5 16H11.5z", "M2.5 10.5c1.5-1.4 3-1.4 4.5 0s3 1.4 4.5 0", "M2.5 15.500c1.5-1.4 3-1.4 4.5 0s3 1.4 4.5 0", "M2.5 20h18")
    val Wall = icon("wall", "M3.5 5h17v14.500h-17z", "M3.5 9.800h17M3.5 14.600h17", "M9 5v4.800M15.5 5v4.800M12.2 9.800v4.800M9 14.600v4.900M15.5 14.600v4.900M6.3 9.800v4.800M18.2 9.800v4.8")
    val Turbine = icon("turbine", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", "M12 9.800C10.5 7.5 11 5.5 13 4", "M14 11.500c2.7-.800 4.5 0 5.5 2", "M10.3 13.300c-.500 2.7-2.2 4-4.5 3.8", fill = "M12 9.800a2.2 2.2 0 1 0 0 4.400a2.2 2.2 0 1 0 0-4.400z")
    val Chart = icon("chart", "M4 20h16", "M6.5 20v-6M11.2 20V9M16 20V4.5")
    val Person = icon("person", "M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8z", "M4.5 20.500c.6-4 3.5-6 7.5-6s6.9 2 7.5 6")
    val Back = icon("back", "M14.5 5.500L8 12l6.5 6.5")
    val Next = icon("next", "M9.5 5.500L16 12l-6.5 6.5")
    val Cloud = icon("cloud", "M7 18.500a4.5 4.5 0 0 1-.600-8.950a6 6 0 0 1 11.5 1.450a3.8 3.8 0 0 1-.400 7.500z")
    val Sliders = icon("sliders", "M5 7h8M17 7h2M5 12h2M11 12h8M5 17h6M15 17h4", "M15 5.200a1.8 1.8 0 1 0 0 3.600a1.8 1.8 0 1 0 0-3.600z", "M9 10.200a1.8 1.8 0 1 0 0 3.600a1.8 1.8 0 1 0 0-3.600z", "M13 15.200a1.8 1.8 0 1 0 0 3.600a1.8 1.8 0 1 0 0-3.600z")
    val Timer = icon("timer", "M12 6a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15z", "M12 9.500v4l2.5 1.5", "M9.5 3h5")
    val Key = icon("key", "M8 11a4 4 0 1 0 0 8a4 4 0 1 0 0-8z", "M11 12.200L19.5 4M16 7.500l2.8 2.8")
    val Archive = icon("archive", "M4 5h16v4H4z", "M5.5 9v10.500h13V9", "M10 13h4")
    val Medal = icon("medal", "M12 10a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11z", "M8.8 10.800L6 3.500h4l2 4.500l2-4.500h4l-2.8 7.3")
    val Info = icon("info", "M12 3.500a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17z", "M12 11v5.500M12 7.800v.1")
    val Calendar = icon("calendar", "M4 6h16v14H4z", "M4 10.500h16M8.5 3.500v4M15.5 3.500v4")
    val Bolt = icon("bolt", fill = "M13.5 2.500L5.5 13.500h5.500l-1.5 8l8.5-11.500h-6z")
}
