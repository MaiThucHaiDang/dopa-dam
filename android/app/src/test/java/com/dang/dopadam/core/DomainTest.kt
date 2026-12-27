package com.dang.dopadam.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DomainTest {
    @Test
    fun takesTheHostOfAnAddress() {
        assertEquals("youtube.com", normalizeDomainInput("  https://www.YouTube.com/watch?v=x  "))
        assertEquals("m.facebook.com", normalizeDomainInput("m.facebook.com:443/a#b"))
        assertEquals("reddit.com", normalizeDomainInput("reddit.com."))
        assertEquals("localhost", normalizeDomainInput("http://localhost:3000"))
    }

    @Test
    fun refusesWhatIsNotAHost() {
        for (input in listOf("", "   ", "youtube", "you tube.com", "-a.com", "a..com", "about:blank", "phở.vn")) {
            assertNull(input, normalizeDomainInput(input))
        }
    }
}
