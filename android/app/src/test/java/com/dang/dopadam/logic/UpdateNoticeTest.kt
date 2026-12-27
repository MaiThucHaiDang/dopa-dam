package com.dang.dopadam.logic

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateNoticeTest {
    @Test
    fun onlyANewerDownloadableVersionThatWasNotPutOff() {
        assertTrue(showUpdate(10001, "url", 10000, 0))
        assertFalse(showUpdate(10000, "url", 10000, 0))
        assertFalse(showUpdate(10001, "", 10000, 0))
        assertFalse(showUpdate(10001, "url", 10000, 10001))
        assertTrue(showUpdate(10002, "url", 10000, 10001))
    }
}
