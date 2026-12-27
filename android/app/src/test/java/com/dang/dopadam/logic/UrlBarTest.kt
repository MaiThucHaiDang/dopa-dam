package com.dang.dopadam.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UrlBarTest {
    @Test
    fun readsTheHost() {
        assertEquals("youtube.com", hostFromUrlBar("youtube.com"))
        assertEquals("m.youtube.com", hostFromUrlBar("m.youtube.com/watch?v=x"))
        assertEquals("facebook.com", hostFromUrlBar("https://www.facebook.com/"))
        assertEquals("youtube.com", hostFromUrlBar("\u200Eyoutube.com"))
    }

    @Test
    fun ignoresSearchesHintsAndLocalNames() {
        for (text in listOf(null, "", "cách nấu phở", "Search or type URL", "localhost", "about:blank")) {
            assertNull(text, hostFromUrlBar(text))
        }
    }
}
