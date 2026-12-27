package com.dang.dopadam.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LinesTest {
    @Test
    fun `every line is complete whatever the seed`() {
        for (seed in -5..40) {
            for (count in listOf(1, 2, 4, 11)) {
                val line = warningLine(count, studying = false, overBudget = false, seed)
                assertFalse(line, line.contains('%'))
                if (count > 3) assertTrue(line, line.contains("$count"))
            }
            assertFalse(timeUpLine(5, seed).contains('%'))
        }
    }

    @Test
    fun `milestones are only the ones shorter than the visit`() {
        assertEquals(listOf(10, 5, 1), milestonesFor(15))
        assertEquals(listOf(5, 1), milestonesFor(10))
        assertEquals(listOf(1), milestonesFor(5))
        assertEquals(emptyList<Int>(), milestonesFor(1))
    }

    @Test
    fun `countdown rounds up and never goes below zero`() {
        assertEquals("5:00", countdownText(299_001))
        assertEquals("0:09", countdownText(8_200))
        assertEquals("0:00", countdownText(-5))
        assertEquals("12:05", countdownText(725_000))
        assertEquals("1:02:05", countdownText(3_725_000))
    }
}
