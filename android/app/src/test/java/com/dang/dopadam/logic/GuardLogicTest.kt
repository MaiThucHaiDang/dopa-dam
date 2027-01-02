package com.dang.dopadam.logic

import com.dang.dopadam.core.Settings
import com.dang.dopadam.core.StudyRule
import com.dang.dopadam.core.StudySource
import com.dang.dopadam.core.StudyStatus
import com.dang.dopadam.data.SettingsCodec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GuardLogicTest {
    private val now = 1_791_810_000_000L
    private val minute = 60_000L
    private val s = Settings()
    private val studying = StudyStatus(true, StudySource.MANUAL, "Ôn Hệ điều hành", now + 30 * minute)

    @Test
    fun theBudgetUsedUpClosesTheDay() {
        fun enter(minutes: Int, left: Double?) = checkDecision(Decision.ENTER, null, now, 5, 0, minutes, null, null, s, now + 9000, left)
        assertEquals(ErrorCode.BUDGET_OVER, enter(5, 0.0))
        assertNull(enter(3, 2.5))
        assertEquals(ErrorCode.INVALID, enter(15, 2.5))
        assertNull(checkDecision(Decision.EXIT, null, now, 30, 3, null, null, null, s, now, 0.0))
        assertEquals(ErrorCode.BUDGET_OVER, checkTagChange("entertainment", null, true, false, true))
        assertNull(checkTagChange(null, "game", false, false, true))
        assertEquals(ErrorCode.BUDGET_OVER, checkFriction(s, s.copy(budgetMinutes = 300), true, false, true))
        assertEquals(ErrorCode.BUDGET_OVER, checkFriction(s, s.copy(budgetMinutes = 0), true, false, true))
        assertNull(checkFriction(s, s.copy(budgetMinutes = 30), false, false, true))
        assertEquals(ErrorCode.BUDGET_OVER, checkProtection(true, false, true, false, true))
        assertNull(checkProtection(false, true, false, false, true))
    }

    @Test
    fun planEscalatesWithRecentWarnings() {
        assertEquals(0, planWarning(emptyList(), now, StudyStatus.NONE, 0.0, s).level)
        assertEquals(1, planWarning(listOf(now - minute), now, StudyStatus.NONE, 0.0, s).level)
        val plan = planWarning(listOf(now - 3 * minute, now - 2 * minute, now - minute), now, StudyStatus.NONE, 0.0, s)
        assertEquals(2, plan.level)
        assertEquals(20, plan.lockSeconds)
        assertEquals(3, plan.n)
        // Older than an hour does not count.
        assertEquals(0, planWarning(listOf(now - 61 * minute), now, StudyStatus.NONE, 0.0, s).level)
    }

    @Test
    fun planUsesLevelThreeWhenStudyingOrOverBudget() {
        val study = planWarning(emptyList(), now, studying, 0.0, s)
        assertEquals(3, study.level)
        assertEquals(listOf(5, 10), study.allowOptions)
        assertEquals("Ôn Hệ điều hành", study.studyLabel)
        assertEquals(3, planWarning(emptyList(), now, StudyStatus.NONE, 90.0, s).level)
        assertEquals(0, planWarning(emptyList(), now, StudyStatus.NONE, 89.9, s).level)
        assertEquals(0, planWarning(emptyList(), now, StudyStatus.NONE, 500.0, s.copy(budgetMinutes = 0)).level)
    }

    @Test
    fun enterNeedsTheLockToBeOverAndAValidOption() {
        fun check(at: Long, minutes: Int?, level: Int = 0) =
            checkDecision(Decision.ENTER, null, now, 5, level, minutes, null, null, s, at)
        assertEquals(ErrorCode.LOCKED, check(now + 2000, 5))
        assertNull(check(now + 4600, 5))
        assertEquals(ErrorCode.INVALID, check(now + 6000, 7))
        assertEquals(ErrorCode.INVALID, check(now + 6000, 15, level = 3))
        assertNull(check(now + 6000, 10, level = 3))
        assertEquals(ErrorCode.INVALID, check(now + 6000, null))
    }

    @Test
    fun alternativeAndRepeatedDecisions() {
        assertNull(checkDecision(Decision.ALTERNATIVE, null, now, 5, 0, null, "Hít đất", 3, s, now))
        assertEquals(ErrorCode.INVALID, checkDecision(Decision.ALTERNATIVE, null, now, 5, 0, null, "Ngủ", 3, s, now))
        assertEquals(ErrorCode.INVALID, checkDecision(Decision.ALTERNATIVE, null, now, 5, 0, null, "Hít đất", 11, s, now))
        assertNull(checkDecision(Decision.EXIT, null, now, 30, 3, null, null, null, s, now))
        assertNull(checkDecision(Decision.EXIT, "exit", now, 5, 0, null, null, null, s, now))
        assertEquals(ErrorCode.ALREADY_DECIDED, checkDecision(Decision.ENTER, "exit", now, 5, 0, 5, null, null, s, now + 9000))
    }

    @Test
    fun tagChanges() {
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkTagChange("entertainment", "study", false, false))
        assertNull(checkTagChange("entertainment", "study", true, false))
        assertNull(checkTagChange(null, "entertainment", false, false))
        assertEquals(ErrorCode.STUDY_LOCKED, checkTagChange(null, "entertainment", true, true))
        assertNull(checkTagChange("game", "game", false, true))
    }

    @Test
    fun appDelayWeakensWhenEffectiveDelayGrows() {
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkAppDelay("game", null, 60, s, false, false))
        assertNull(checkAppDelay("game", null, 10, s, false, false))
        assertNull(checkAppDelay("game", 60, null, s, false, false))
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkAppDelay("entertainment", null, 5, s, false, false))
        assertEquals(ErrorCode.INVALID, checkAppDelay("game", null, 500, s, true, false))
        assertEquals(ErrorCode.STUDY_LOCKED, checkAppDelay("game", null, 10, s, true, true))
    }

    @Test
    fun frictionChanges() {
        assertNull(checkFriction(s, s.copy(lockSeconds = listOf(5, 10, 25, 40)), false, false))
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkFriction(s, s.copy(lockSeconds = listOf(5, 5, 20, 30)), false, false))
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkFriction(s, s.copy(budgetMinutes = 120), false, false))
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkFriction(s, s.copy(budgetMinutes = 0), false, false))
        assertNull(checkFriction(s, s.copy(budgetMinutes = 60), false, false))
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkFriction(s, s.copy(tagDelays = mapOf("game" to 60)), false, false))
        assertNull(checkFriction(s, s.copy(tagDelays = mapOf("game" to 10)), false, false))
        assertEquals(ErrorCode.INVALID, checkFriction(s, s.copy(lockSeconds = listOf(5, 10)), true, false))
        assertEquals(ErrorCode.STUDY_LOCKED, checkFriction(s, s.copy(budgetMinutes = 60), true, true))
    }

    @Test
    fun allowOptionsAreValidatedAndRaisingTheLongestNeedsConfirmation() {
        fun with(normal: List<Int>, restricted: List<Int>) = s.copy(allowOptionsNormal = normal, allowOptionsRestricted = restricted)
        for (bad in listOf(
            with(listOf(600), listOf(5)),
            with(listOf(0, 5), listOf(5)),
            with(listOf(1, 2, 3, 4, 5), listOf(5)),
            with(listOf(5), listOf(11)),
            with(listOf(5), emptyList()),
            with(emptyList(), listOf(5)),
            with(listOf(-5), listOf(5)),
        )) {
            assertEquals(ErrorCode.INVALID, checkFriction(s, bad, true, false))
        }
        // The legal extremes: four options, 120 and 10 minutes.
        assertNull(checkFriction(s, with(listOf(1, 2, 3, 120), listOf(10)), true, false))
        val longer = with(listOf(5, 15, 60), listOf(5, 10))
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkFriction(s, longer, false, false))
        assertNull(checkFriction(s, longer, true, false))
        assertEquals(ErrorCode.STUDY_LOCKED, checkFriction(s, longer, true, true))
        // A longer restricted window weakens too; a shorter or reordered list does not.
        val shortRestricted = s.copy(allowOptionsRestricted = listOf(5))
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkFriction(shortRestricted, s, false, false))
        assertNull(checkFriction(s, with(listOf(5, 15), listOf(5)), false, false))
        assertNull(checkFriction(s, with(listOf(30, 15, 5), listOf(10, 5)), false, false))
    }

    @Test
    fun protection() {
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkProtection(true, false, false, false))
        assertNull(checkProtection(true, false, true, false))
        assertEquals(ErrorCode.STUDY_LOCKED, checkProtection(true, false, true, true))
        assertNull(checkProtection(false, true, false, true))
    }

    @Test
    fun settingsCodecRoundTripsAndRepairs() {
        val custom = Settings(listOf(3, 6, 9, 45), listOf(10, 20), listOf(3), 120, mapOf("game" to 40))
        assertEquals(custom, SettingsCodec.decode(SettingsCodec.encode(custom)))
        assertEquals(Settings(), SettingsCodec.decode("not json"))
        assertEquals(Settings(), SettingsCodec.decode(null))
        assertEquals(Settings().lockSeconds, SettingsCodec.decode("""{"lockSeconds":[1,2]}""").lockSeconds)
    }

    @Test
    fun oneBadSyncedValueDoesNotResetTheOtherSettings() {
        // Same input as the agent: bad lock times and a bad delay are dropped, the budget stays.
        val d = SettingsCodec.decode("""{"lockSeconds":[6,12,24,36.5],"tagDelays":{"game":"x"},"budgetMinutes":60}""")
        assertEquals(Settings().lockSeconds, d.lockSeconds)
        assertEquals(60, d.budgetMinutes)
        assertEquals(emptyMap<String, Int>(), d.tagDelays)
        assertEquals(Settings().allowOptionsNormal, d.allowOptionsNormal)
        assertEquals(Settings().allowOptionsRestricted, d.allowOptionsRestricted)
        // Good entries next to a bad one are kept.
        val e = SettingsCodec.decode("""{"lockSeconds":[1,2,3,4],"allowOptionsNormal":[5,"x"],"tagDelays":{"game":40,"entertainment":"x"},"budgetMinutes":"90"}""")
        assertEquals(listOf(1, 2, 3, 4), e.lockSeconds)
        assertEquals(Settings().allowOptionsNormal, e.allowOptionsNormal)
        assertEquals(mapOf("game" to 40), e.tagDelays)
        assertEquals(Settings().budgetMinutes, e.budgetMinutes)
        // A number written with a fraction is not a whole number, even when it is 6.0; null and nested values are bad.
        assertEquals(Settings().lockSeconds, SettingsCodec.decode("""{"lockSeconds":[6.0,12,24,36]}""").lockSeconds)
        assertEquals(Settings().lockSeconds, SettingsCodec.decode("""{"lockSeconds":[6,12,24,null]}""").lockSeconds)
        assertEquals(Settings(), SettingsCodec.decode("""{"lockSeconds":"x","tagDelays":[1],"budgetMinutes":null}"""))
        assertEquals(Settings(), SettingsCodec.decode("[1,2]"))
    }

    @Test
    fun studyRulesAndEndingEarly() {
        val tz = 420
        val rule = StudyRule("r1", listOf(1, 2, 3, 4, 5), "19:30", "22:00", "Giờ tự học", emptyList())
        // now = Monday 20:00 +07, inside the window.
        assertNull(checkStudyRuleChange(null, rule, false, false, now, tz))
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkStudyRuleChange(rule, null, false, false, now, tz))
        assertEquals(ErrorCode.STUDY_LOCKED, checkStudyRuleChange(rule, rule.copy(end = "21:00"), true, true, now, tz))
        assertNull(checkStudyRuleChange(rule, rule.copy(end = "23:00"), false, true, now, tz))
        assertNull(checkStudyRuleChange(rule, rule.copy(label = "Ôn thi"), false, true, now, tz))
        assertEquals(ErrorCode.INVALID, checkStudyStop(studyActive = false, confirmed = true))
        assertEquals(ErrorCode.NEEDS_CONFIRM, checkStudyStop(studyActive = true, confirmed = false))
        assertNull(checkStudyStop(studyActive = true, confirmed = true))
    }
}

class OpenTrackerTest {
    private val t0 = 1_000_000L

    @Test
    fun delayCountsOnlyWhileInFrontAndContinuesAfterSwitching() {
        val tr = OpenTracker()
        tr.enter("game", t0)
        assertFalse(tr.isDue("game", t0 + 20_000, 30_000))
        tr.leave("game", t0 + 20_000)
        // Away for two minutes: the count pauses.
        tr.enter("game", t0 + 140_000)
        assertFalse(tr.isDue("game", t0 + 145_000, 30_000))
        assertTrue(tr.isDue("game", t0 + 150_000, 30_000))
    }

    @Test
    fun aLongAbsenceStartsANewOpen() {
        val tr = OpenTracker()
        tr.enter("game", t0)
        tr.leave("game", t0 + 25_000)
        tr.enter("game", t0 + 25_000 + 11 * 60_000)
        assertFalse(tr.isDue("game", t0 + 25_000 + 11 * 60_000 + 10_000, 30_000))
    }

    @Test
    fun afterAWarningComingBackIsImmediate() {
        val tr = OpenTracker()
        tr.enter("game", t0)
        assertTrue(tr.isDue("game", t0 + 30_000, 30_000))
        tr.markWarned("game")
        tr.leave("game", t0 + 31_000)
        tr.enter("game", t0 + 60_000)
        assertTrue(tr.isDue("game", t0 + 60_000, 30_000))
    }

    @Test
    fun zeroDelayIsDueAtOnce() {
        val tr = OpenTracker()
        tr.enter("yt", t0)
        assertTrue(tr.isDue("yt", t0, 0))
        assertFalse(tr.isDue("unknown", t0, 0))
    }
}
