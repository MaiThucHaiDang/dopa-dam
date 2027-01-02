import XCTest
@testable import DopaDamCore

final class EnergyTests: XCTestCase {
    func testExitsPayUpToTheCapStudyPaysPerFullBlock() {
        XCTAssertEqual(energyOf(exits: 0, alternatives: 0, studyMinutes: 0), 0)
        XCTAssertEqual(energyOf(exits: 40, alternatives: 0, studyMinutes: 0), 12)
        XCTAssertEqual(energyOf(exits: 0, alternatives: 50, studyMinutes: 0), 12)
        XCTAssertEqual(energyOf(exits: 3, alternatives: 2, studyMinutes: 49.9), 3 + 2 * 2 + 3)
        XCTAssertEqual(energyOf(exits: 0, alternatives: 0, studyMinutes: 50), 6)
    }

    func testRanksChangeExactlyAtTheirThreshold() {
        XCTAssertEqual(rankOf(49).rank, .earth)
        XCTAssertEqual(rankOf(50).rank, .stone)
        XCTAssertEqual(rankOf(49).missing, 1)
        XCTAssertEqual(rankOf(25).progress, 0.5)
        XCTAssertNil(rankOf(5000).next)
        XCTAssertEqual(rankOf(5000).progress, 1)
    }

    func testADayIsAddedToTheBooksOnceWhenItIsOver() {
        let days = [(day: "2026-12-25", energy: 5), (day: "2026-12-26", energy: 7), (day: "2026-12-27", energy: 9)]
        let first = closeDays(nil, days: days, today: "2026-12-27")
        XCTAssertEqual(first, EnergyLedger(total: 12, lastDay: "2026-12-26"))
        XCTAssertEqual(closeDays(first, days: days, today: "2026-12-27"), first)
        let next = Array(days.dropFirst()) + [(day: "2026-12-28", energy: 1)]
        XCTAssertEqual(closeDays(first, days: next, today: "2026-12-28"), EnergyLedger(total: 21, lastDay: "2026-12-27"))
        XCTAssertEqual(closeDays(nil, days: [(day: "2026-12-27", energy: 9)], today: "2026-12-27"),
                       EnergyLedger(total: 0, lastDay: ""))
    }

    func testTheStreakStopsAtAnOverflowAndAtTheFirstDayOfUse() {
        let used = ["2026-12-24": 200, "2026-12-25": 90, "2026-12-27": 10]
        XCTAssertEqual(damStreak(used: used, today: "2026-12-27", firstDay: "2026-12-01", budgetMinutes: 90), 3)
        XCTAssertEqual(damStreak(used: used, today: "2026-12-27", firstDay: "2026-12-26", budgetMinutes: 90), 2)
        XCTAssertEqual(damStreak(used: used, today: "2026-12-27", firstDay: "2026-12-26", budgetMinutes: 0), 0)
        XCTAssertEqual(damStreak(used: ["2026-12-27": 91], today: "2026-12-27", firstDay: "2026-12-20", budgetMinutes: 90), 0)
    }

    func testTheStreakDoesNotCountDaysTheLogNoLongerKnows() {
        let clean = { (start: String?) in
            damStreak(used: [:], today: "2026-12-27", firstDay: "2026-01-01", budgetMinutes: 90, keptFrom: "2026-11-28", savedStart: start)
        }
        XCTAssertEqual(clean(nil), 30)
        XCTAssertEqual(clean("2026-11-20"), 38)
        XCTAssertEqual(clean("2025-12-01"), damStreak(used: [:], today: "2026-12-27", firstDay: "2026-01-01", budgetMinutes: 90))
        XCTAssertEqual(damStreak(used: ["2026-12-20": 200], today: "2026-12-27", firstDay: "2026-01-01", budgetMinutes: 90,
                                 keptFrom: "2026-11-28", savedStart: "2026-11-20"), 7)
    }

    func testClearingTheLogKeepsTheStreakAndTheOpenGate() {
        let now: Int64 = 1_798_340_400_000
        var s = AppState()
        s.settings.budgetMinutes = 90
        s.firstUsedDay = "2026-12-01"
        s.grantedMinutes = [daysBefore(dayKey(now, tzOffsetMinutes: 420), 2): 200]
        s.visits = [Visit(app: "A", minutes: 2, startedAt: now - 60_000, endsAt: now + 60_000)]
        let before = s.damSummary(now: now, tz: 420).streak
        XCTAssertEqual(before, 2)
        guard case .success = s.clearLog(confirmed: true, now: now, tz: 420) else { return XCTFail("refused") }
        XCTAssertEqual(s.damSummary(now: now, tz: 420).streak, before)
        XCTAssertEqual(s.runningVisits(now: now).count, 1)
    }

    func testClearingTheLogKeepsALongStreakAndIsRefusedOnceTheBudgetIsUsedUp() {
        let now: Int64 = 1_798_340_400_000
        let today = dayKey(now, tzOffsetMinutes: 420)
        var s = AppState()
        s.settings.budgetMinutes = 90
        s.firstUsedDay = daysBefore(today, 39)
        s.streakStart = daysBefore(today, 39)
        XCTAssertEqual(s.damSummary(now: now, tz: 420).streak, 40)
        guard case .success = s.clearLog(confirmed: true, now: now, tz: 420) else { return XCTFail("refused") }
        s.closeBooks(now: now, tz: 420)
        XCTAssertEqual(s.damSummary(now: now, tz: 420).streak, 40)
        s.grantedMinutes[today] = 200
        XCTAssertEqual(s.damSummary(now: now, tz: 420).streak, 0)
        guard case .failure(.budgetOver) = s.clearLog(confirmed: true, now: now, tz: 420) else { return XCTFail("cleared") }
        s.closeBooks(now: now, tz: 420)
        XCTAssertEqual(s.damSummary(now: now, tz: 420).streak, 0)
        // Opening an app again that day does not bring the day back.
        _ = s.recordWarning(app: "TikTok", now: now + 1000, tz: 420)
        XCTAssertEqual(s.damSummary(now: now + Ms.day, tz: 420).streak, 1)
    }

    func testDayNumbersRoundTrip() {
        for date in ["1970-01-01", "2000-02-29", "2026-12-31", "2027-01-01", "2027-03-01"] {
            XCTAssertEqual(formatLocalDate(localMs: dayNumber(date)! * Ms.day), date)
        }
        XCTAssertNil(dayNumber("yesterday"))
    }

    func testOpenedMostCountsLeavingAndDoingSomethingElseAsTurningBack() {
        let list = openedMost([("a", .exit), ("a", .enter), ("b", .alternative), ("a", nil), ("c", .exit)], limit: 2)
        XCTAssertEqual(list, [OpenedMost(object: "a", opens: 3, exits: 1), OpenedMost(object: "b", opens: 1, exits: 1)])
    }

    func testBadgesComeFromTheNumbersBestStreakCountsAfterItBroke() {
        let list = badges(total: 60, streak: 1, bestStreak: 8, exits: 1, alternatives: 0, studyMinutes: 0)
        let earned = Set(list.filter { $0.earned }.map { $0.id })
        XCTAssertEqual(earned, ["first", "streak3", "streak7"])
    }
}

final class LinesTests: XCTestCase {
    func testEveryLineIsCompleteWhateverTheSeed() {
        for seed in -5...40 {
            for count in [1, 2, 4, 11] {
                let line = warningLine(count: count, studying: false, overBudget: false, seed: seed)
                XCTAssertFalse(line.contains("%"), line)
                if count > 3 { XCTAssertTrue(line.contains("\(count)"), line) }
            }
            XCTAssertFalse(timeUpLine(minutes: 5, seed: seed).contains("%"))
        }
    }

    func testMilestonesAreOnlyTheOnesShorterThanTheVisit() {
        XCTAssertEqual(milestonesFor(15), [10, 5, 1])
        XCTAssertEqual(milestonesFor(10), [5, 1])
        XCTAssertEqual(milestonesFor(5), [1])
        XCTAssertEqual(milestonesFor(1), [])
    }

    func testCountdownRoundsUpAndNeverGoesBelowZero() {
        XCTAssertEqual(countdownText(ms: 299_001), "5:00")
        XCTAssertEqual(countdownText(ms: 8_200), "0:09")
        XCTAssertEqual(countdownText(ms: -5), "0:00")
        XCTAssertEqual(countdownText(ms: 725_000), "12:05")
        XCTAssertEqual(countdownText(ms: 3_725_000), "1:02:05")
    }
}

final class VisitTests: XCTestCase {
    private let now: Int64 = 1_800_000_000_000
    private let minute: Int64 = 60_000

    private func entered(minutes: Int = 15) -> AppState {
        var state = AppState()
        guard case .success(let context) = state.recordWarning(app: "YouTube", now: now, tz: 420) else { return state }
        _ = state.decide(eventId: context.eventId, choice: .enter(minutes: minutes), now: now + minute, tz: 420)
        return state
    }

    func testVaoStartsAVisitThatIsShownOnceWhenItIsOver() {
        var state = entered()
        let end = now + 16 * minute
        XCTAssertEqual(state.runningVisits(now: now + 2 * minute).map { $0.endsAt }, [end])
        XCTAssertNil(state.endedVisit(now: end - 1))
        XCTAssertEqual(state.endedVisit(now: end)?.app, "YouTube")
        // The shortcut asking again after the end must not lose it.
        XCTAssertTrue(state.shouldAsk(app: "YouTube", now: end + 1))
        XCTAssertNotNil(state.endedVisit(now: end + 1))
        state.markEndedVisitsSeen(now: end + 1)
        XCTAssertNil(state.endedVisit(now: end + 2))
    }

    func testClosingTheGateEndsTheVisitAndAsksAgain() {
        var state = entered()
        state.closeGate(app: "youtube")
        XCTAssertTrue(state.runningVisits(now: now + 2 * minute).isEmpty)
        XCTAssertTrue(state.shouldAsk(app: "YouTube", now: now + 2 * minute))
        XCTAssertNil(state.endedVisit(now: now + 60 * minute))
    }

    func testRemindersOnlyForMilestonesShorterThanTheVisit() {
        let visit = entered().visits[0]
        let specs = visitNotificationSpecs(visit, milestones: true)
        XCTAssertEqual(specs.map { $0.fireAt }, [10, 5, 1, 0].map { visit.endsAt - Int64($0) * minute })
        XCTAssertEqual(specs.last?.title, "Vỡ đập! Hết giờ YouTube")
        XCTAssertEqual(visitNotificationSpecs(visit, milestones: false).count, 1)
        XCTAssertTrue(specs.allSatisfy { NotificationIds.visit(app: "YouTube").contains($0.identifier) })
    }

    func testEnergyStreakAndLevelFromTheState() {
        var state = entered(minutes: 30)
        guard case .success(let context) = state.recordWarning(app: "TikTok", now: now + 40 * minute, tz: 420) else {
            return XCTFail("no warning")
        }
        _ = state.decide(eventId: context.eventId, choice: .exit, now: now + 40 * minute, tz: 420)
        let summary = state.damSummary(now: now + 41 * minute, tz: 420)
        XCTAssertEqual(summary.usedMinutes, 30)
        XCTAssertEqual(summary.energyToday, 1)
        XCTAssertEqual(summary.totalEnergy, 1)
        XCTAssertEqual(summary.streak, 1)
        XCTAssertEqual(summary.week.count, 7)
        // The next day the energy is in the ledger, and counted once.
        state.closeBooks(now: now + Ms.day, tz: 420)
        state.closeBooks(now: now + Ms.day, tz: 420)
        XCTAssertEqual(state.ledger?.total, 1)
        XCTAssertEqual(state.damSummary(now: now + Ms.day, tz: 420).totalEnergy, 1)
        XCTAssertEqual(state.damSummary(now: now + Ms.day, tz: 420).streak, 2)
    }

    func testOverlappingStudySessionsCountOnce() {
        var state = AppState()
        _ = state.startStudy(minutes: 50, label: nil, now: now, tz: 420)
        _ = state.startStudy(minutes: 50, label: nil, now: now + 25 * minute, tz: 420)
        let summary = state.damSummary(now: now + 200 * minute, tz: 420)
        XCTAssertEqual(summary.studyMinutes28, 100)
    }

    func testClearingTheLogKeepsTodaysElectricity() {
        var state = entered(minutes: 30)
        guard case .success(let context) = state.recordWarning(app: "TikTok", now: now + 40 * minute, tz: 420) else {
            return XCTFail("no warning")
        }
        _ = state.decide(eventId: context.eventId, choice: .exit, now: now + 40 * minute, tz: 420)
        guard case .success = state.clearLog(confirmed: true, now: now + 41 * minute, tz: 420) else { return XCTFail("refused") }
        XCTAssertEqual(state.damSummary(now: now + 41 * minute, tz: 420).totalEnergy, 1)
        XCTAssertEqual(state.damSummary(now: now + Ms.day, tz: 420).totalEnergy, 1)
    }

    func testMoreStudyTimeIsAddedAfterThePlannedEnd() throws {
        var s = AppState()
        _ = try s.startStudy(minutes: 50, label: nil, now: now, tz: 420).get()
        let more = try s.startStudy(minutes: 25, label: nil, now: now + 10 * minute, tz: 420).get()
        XCTAssertEqual(more.end, now + 75 * minute)
        XCTAssertEqual(s.studyStatus(now: now + 60 * minute, tz: 420).endsAt, more.end)
        XCTAssertEqual(try s.startStudy(minutes: 480, label: nil, now: now + 10 * minute, tz: 420).get().end, now + 490 * minute)
    }

    func testAnOldStateFileStillLoadsAndNewFieldsSurvive() throws {
        let old = Data(#"{"schema":1,"events":[{"id":"a","app":"YouTube","shownAt":1}],"grantedMinutes":{}}"#.utf8)
        var state = try AppState.decode(old)
        XCTAssertTrue(state.onboarded)
        XCTAssertTrue(state.prefs.motion)
        XCTAssertTrue(state.visits.isEmpty)
        XCTAssertFalse(try AppState.decode(Data("{}".utf8)).onboarded)
        state.prefs.motion = false
        state.ledger = EnergyLedger(total: 3, lastDay: "2026-01-01")
        XCTAssertEqual(try AppState.decode(state.encoded()), state)
    }
}

final class MasonryTests: XCTestCase {
    func testTheWallIsCoveredWithoutGapsOrOverlaps() {
        let stones = stoneLayout(courses: 9, perCourse: 4)
        for course in 0..<9 {
            let row = stones.filter { $0.course == course }
            XCTAssertEqual(row.count, 4 + course % 2)
            var x = 0.0
            for s in row {
                XCTAssertEqual(s.x, x, accuracy: 1e-9)
                XCTAssertGreaterThan(s.w, 0)
                x += s.w
            }
            XCTAssertEqual(x, 1, accuracy: 1e-9)
        }
        XCTAssertEqual(stones.last!.y + stones.last!.h, 1, accuracy: 1e-9)
        XCTAssertEqual(stones, stoneLayout(courses: 9, perCourse: 4))
    }

    func testCracksAndFlyingStonesAreSeeded() {
        let cracks = crackPattern()
        XCTAssertEqual(cracks.count, 7 * 7)
        XCTAssertEqual(cracks, crackPattern())
        XCTAssertTrue(cracks.allSatisfy { $0.from >= 0 && $0.to <= 1 && $0.from <= $0.to })
        XCTAssertEqual(flyingStones().count, stoneLayout(courses: 9, perCourse: 5, seed: 5).count)
    }

    func testRandomStaysInRange() {
        var random = DamRandom(3)
        for _ in 0..<1000 {
            XCTAssertTrue((0..<5).contains(random.int(5)))
            XCTAssertTrue((0..<8).contains(random.int(8)))
            let f = random.float()
            XCTAssertTrue(f >= 0 && f < 1)
        }
    }
}
