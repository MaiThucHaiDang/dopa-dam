// Tab "Canh giữ": what the dam holds back, in three views.
package com.dang.dopadam.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun GuardScreen(vm: MainViewModel, first: Int = 0) {
    var view by rememberSaveable(first) { mutableIntStateOf(first) }
    Column(Modifier.fillMaxSize().padding(top = 14.dp)) {
        Text("Canh giữ", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(horizontal = 18.dp))
        Segments(listOf("Ứng dụng", "Trang web", "Giờ nguy cơ"), view, Modifier.padding(horizontal = 18.dp, vertical = 12.dp)) { view = it }
        SegmentContent(view) { shown -> when (shown) {
            0 -> AppsScreen(vm)
            1 -> Column(
                Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 18.dp).padding(bottom = 26.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) { SitesContent(vm) }
            else -> Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 18.dp).padding(bottom = 26.dp)) { RiskHoursCard(vm) }
        } }
    }
}
