package com.dang.dopadam.logic

import org.junit.Assert.assertEquals
import org.junit.Test

class CommonSitesTest {
    @Test
    fun `domains of one site are one entry, unknown domains stand for themselves`() {
        assertEquals(
            listOf(CommonSite("X", listOf("x.com", "twitter.com")), CommonSite("vnexpress.net", listOf("vnexpress.net"))),
            groupSites(listOf("x.com", "vnexpress.net", "twitter.com")),
        )
    }
}
