package com.dang.dopadam.logic

import com.dang.dopadam.data.DayStat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EnergyTest {
    @Test
    fun `exits pay up to the cap, study pays per full block`() {
        assertEquals(0, energyOf(0, 0, 0.0))
        assertEquals(12, energyOf(40, 0, 0.0))
        assertEquals(12, energyOf(0, 50, 0.0))
        assertEquals(3 + 2 * 2 + 3, energyOf(3, 2, 49.9))
        assertEquals(6, energyOf(0, 0, 50.0))
    }

    @Test
    fun `ranks change exactly at their threshold`() {
        assertEquals(DamRank.EARTH, rankOf(49).rank)
        assertEquals(DamRank.STONE, rankOf(50).rank)
        assertEquals(1, rankOf(49).missing)
        assertEquals(0.5f, rankOf(25).progress)
        assertEquals(null, rankOf(5000).next)
        assertEquals(1f, rankOf(5000).progress)
    }

    @Test
    fun `a day is added to the books once, when it is over`() {
        val days = listOf("2026-12-25" to 5, "2026-12-26" to 7, "2026-12-27" to 9)
        val first = closeDays(null, days, "2026-12-27")
        assertEquals(EnergyLedger(12, "2026-12-26"), first)
        assertEquals(first, closeDays(first, days, "2026-12-27"))
        // Next day; the oldest days have left the log meanwhile.
        assertEquals(EnergyLedger(21, "2026-12-27"), closeDays(first, days.drop(1) + ("2026-12-28" to 1), "2026-12-28"))
        assertEquals(EnergyLedger(0, ""), closeDays(null, listOf("2026-12-27" to 9), "2026-12-27"))
    }

    private fun day(day: String, minutes: Double) = DayStat(day, minutes = mapOf("entertainment" to minutes / 2, "game" to minutes / 2))

    @Test
    fun `the streak stops at an overflow and at the first day of use`() {
        val stats = listOf(day("2026-12-24", 200.0), day("2026-12-25", 90.0), day("2026-12-26", 0.0), day("2026-12-27", 10.0))
        assertEquals(3, damStreak(stats, "2026-12-27", "2026-12-01", 90))
        // All kept days are clean: back to where the streak began, not to the first day of use.
        val clean = listOf(day("2026-12-25", 90.0), day("2026-12-26", 0.0), day("2026-12-27", 10.0))
        assertEquals(3, damStreak(clean, "2026-12-27", "2026-01-01", 90))
        assertEquals(8, damStreak(clean, "2026-12-27", "2026-01-01", 90, "2026-12-20"))
        assertEquals(2, damStreak(stats, "2026-12-27", "2026-12-26", 90))
        assertEquals(0, damStreak(stats, "2026-12-27", "2026-12-26", 0))
        assertEquals(0, damStreak(listOf(day("2026-12-27", 91.0)), "2026-12-27", "2026-12-20", 90))
    }

    @Test
    fun `clearing the log keeps a long streak and a day over the budget`() {
        val clean = (0L..29L).map { day(java.time.LocalDate.parse("2026-12-27").minusDays(it).toString(), 0.0) }
        val start = dayAfterClear("2026-12-27", 40, 90)
        assertEquals("2026-11-18", start)
        assertEquals(40, damStreak(clean, "2026-12-27", start, 90, start))
        val tomorrow = dayAfterClear("2026-12-27", 0, 90)
        assertEquals("2026-12-28", tomorrow)
        assertEquals(0, damStreak(clean, "2026-12-27", tomorrow, 90))
        assertEquals("2026-12-27", dayAfterClear("2026-12-27", 0, 0))
    }

    @Test
    fun `more study time goes after the planned end`() {
        val min = 60_000L
        assertEquals(25 * min, studyEnd(0, null, 25))
        assertEquals(65 * min, studyEnd(0, 40 * min, 25))
        assertEquals(480 * min, studyEnd(0, 40 * min, 480))
        assertEquals(500 * min, studyEnd(0, 500 * min, 25))
    }

    @Test
    fun `opened most counts leaving and doing something else as turning back`() {
        val list = openedMost(listOf("a" to "exit", "a" to "enter", "b" to "alternative", "a" to null, "c" to "exit"), limit = 2)
        assertEquals(listOf(OpenedMost("a", 3, 1), OpenedMost("b", 1, 1)), list)
    }

    @Test
    fun `badges come from the numbers, best streak counts after it broke`() {
        val list = badges(total = 60, streak = 1, bestStreak = 8, exits = 1, alternatives = 0, studyMinutes = 0).associateBy { it.id }
        assertTrue(list.getValue("first").earned)
        assertTrue(list.getValue("streak7").earned)
        assertFalse(list.getValue("streak30").earned)
        assertFalse(list.getValue("exit50").earned)
    }
}
