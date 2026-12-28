import Foundation

/// One "Vào": the app is open for a while. Kept until its "Vỡ đập!" screen has been seen.
public struct Visit: Codable, Equatable, Sendable {
    public var app: String
    public var minutes: Int
    public var startedAt: Int64
    public var endsAt: Int64
    public var seen: Bool

    public init(app: String, minutes: Int, startedAt: Int64, endsAt: Int64, seen: Bool = false) {
        self.app = app
        self.minutes = minutes
        self.startedAt = startedAt
        self.endsAt = endsAt
        self.seen = seen
    }
}

/// What the user chose about the pictures. None of these weakens protection.
public struct DamPrefs: Codable, Equatable, Sendable {
    /// Water, falling stones, the burst.
    public var motion = true
    public var haptics = true
    /// The countdown on the lock screen and in the Dynamic Island.
    public var liveActivity = true
    /// Notifications at 10, 5 and 1 minutes left.
    public var milestones = true

    public init() {}

    enum CodingKeys: String, CodingKey { case motion, haptics, liveActivity, milestones }

    public init(from decoder: Decoder) throws {
        self.init()
        guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
        motion = c.tolerant(Bool.self, .motion) ?? true
        haptics = c.tolerant(Bool.self, .haptics) ?? true
        liveActivity = c.tolerant(Bool.self, .liveActivity) ?? true
        milestones = c.tolerant(Bool.self, .milestones) ?? true
    }
}

/// The numbers behind the dam pictures, the badges and the statistics.
public struct DamSummary: Equatable, Sendable {
    public var usedMinutes: Int
    public var budgetMinutes: Int
    /// used / budget; 0 without a budget.
    public var level: Double
    public var energyToday: Int
    public var totalEnergy: Int
    public var streak: Int
    public var bestStreak: Int
    public var exits28: Int
    public var alternatives28: Int
    public var studyMinutes28: Int
    /// The last seven days, oldest first: day key and minutes granted.
    public var week: [WeekDay]
    public var firstDay: String

    public struct WeekDay: Equatable, Sendable, Identifiable {
        public var id: String { day }
        public var day: String
        public var minutes: Int
        /// "T2" ... "CN".
        public var name: String
    }

    public var rank: RankState { rankOf(totalEnergy) }
    public var badgeList: [Badge] {
        badges(total: totalEnergy, streak: streak, bestStreak: bestStreak, exits: exits28,
               alternatives: alternatives28, studyMinutes: studyMinutes28)
    }
}

extension AppState {
    /// Minutes of manual study per day key, overlapping sessions counted once, only the time that has passed.
    func studyMinutesByDay(now: Int64, tz: Int) -> [String: Double] {
        var result: [String: Double] = [:]
        var coveredUntil = Int64.min
        for s in manualStudy.sorted(by: { $0.start < $1.start }) {
            let from = max(s.start, coveredUntil)
            let to = min(s.end, now)
            if to > from {
                result[dayKey(s.start, tzOffsetMinutes: tz), default: 0] += Double(to - from) / Double(Ms.minute)
            }
            coveredUntil = max(coveredUntil, to)
        }
        return result
    }

    private func energyByDay(now: Int64, tz: Int) -> [String: Int] {
        var exits: [String: Int] = [:]
        var alternatives: [String: Int] = [:]
        for e in events {
            let day = dayKey(e.shownAt, tzOffsetMinutes: tz)
            if e.decision == .exit { exits[day, default: 0] += 1 }
            if e.decision == .alternative { alternatives[day, default: 0] += 1 }
        }
        let study = studyMinutesByDay(now: now, tz: tz)
        var result: [String: Int] = [:]
        for day in Set(exits.keys).union(alternatives.keys).union(study.keys) {
            result[day] = energyOf(exits: exits[day] ?? 0, alternatives: alternatives[day] ?? 0, studyMinutes: study[day] ?? 0)
        }
        return result
    }

    private func earliestDay(now: Int64, tz: Int) -> String {
        let today = dayKey(now, tzOffsetMinutes: tz)
        // Once written down it stands: after the log was cleared, older warnings of that day do not count (see
        // `clearLog`), and a day over the budget stays out until tomorrow.
        if let first = firstUsedDay { return first == daysBefore(today, -1) ? first : min(first, today) }
        var days = [today]
        if let first = events.map({ $0.shownAt }).min() { days.append(dayKey(first, tzOffsetMinutes: tz)) }
        return days.min()!
    }

    public func damSummary(now: Int64, tz: Int) -> DamSummary {
        let today = dayKey(now, tzOffsetMinutes: tz)
        let energy = energyByDay(now: now, tz: tz)
        let closed = ledger?.lastDay ?? ""
        let open = energy.filter { $0.key > closed && $0.key <= today }.reduce(0) { $0 + $1.value }
        let first = earliestDay(now: now, tz: tz)
        let used = grantedMinutes[today] ?? 0
        let budget = settings.budgetMinutes
        let streak = damStreak(
            used: grantedMinutes, today: today, firstDay: first, budgetMinutes: budget,
            keptFrom: daysBefore(today, AppState.retentionDays - 1), savedStart: streakStart)
        let cutoff = now - 28 * Ms.day
        let recent = events.filter { $0.shownAt >= cutoff }
        let study = studyMinutesByDay(now: now, tz: tz)
        let cutoffDay = dayKey(cutoff, tzOffsetMinutes: tz)
        var week: [DamSummary.WeekDay] = []
        let names = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]
        let todayNumber = dayNumber(today) ?? 0
        for back in stride(from: Int64(6), through: 0, by: -1) {
            let number = todayNumber - back
            let key = formatLocalDate(localMs: number * Ms.day)
            week.append(DamSummary.WeekDay(day: key, minutes: grantedMinutes[key] ?? 0, name: names[isoWeekday(ofDay: number) - 1]))
        }
        return DamSummary(
            usedMinutes: used, budgetMinutes: budget,
            level: budget > 0 ? Double(used) / Double(budget) : 0,
            energyToday: energy[today] ?? 0, totalEnergy: (ledger?.total ?? 0) + open,
            streak: streak, bestStreak: max(bestStreak, streak),
            exits28: recent.filter { $0.decision == .exit }.count,
            alternatives28: recent.filter { $0.decision == .alternative }.count,
            studyMinutes28: Int(study.filter { $0.key >= cutoffDay }.reduce(0) { $0 + $1.value }),
            week: week, firstDay: first)
    }

    /// Writes finished days into the ledger and remembers the first day of use and the best streak. Call it
    /// before `prune`, which throws the old log away.
    public mutating func closeBooks(now: Int64, tz: Int) {
        let today = dayKey(now, tzOffsetMinutes: tz)
        let summary = damSummary(now: now, tz: tz)
        firstUsedDay = summary.firstDay
        bestStreak = summary.bestStreak
        streakStart = summary.streak > 0 ? daysBefore(today, summary.streak - 1) : nil
        ledger = closeDays(ledger, days: energyByDay(now: now, tz: tz).map { (day: $0.key, energy: $0.value) }, today: today)
    }

    /// Apps and how often the wall fell for them over the last 28 days, under their latest spelling.
    public func openedMostApps(now: Int64, limit: Int = 5) -> [OpenedMost] {
        let recent = events.filter { $0.shownAt >= now - 28 * Ms.day }
        var names: [String: String] = [:]
        for e in recent { if let key = AppName.key(e.app) { names[key] = e.app } }
        let list = recent.compactMap { e in AppName.key(e.app).map { (object: $0, decision: e.decision) } }
        return openedMost(list, limit: limit).map { OpenedMost(object: names[$0.object] ?? $0.object, opens: $0.opens, exits: $0.exits) }
    }

    // MARK: Visits

    /// Visits whose time is not over yet, soonest to end first.
    public func runningVisits(now: Int64) -> [Visit] {
        visits.filter { $0.endsAt > now }.sorted { $0.endsAt < $1.endsAt }
    }

    /// The visit that ended and has not been shown yet (within half a day), newest first.
    public func endedVisit(now: Int64) -> Visit? {
        visits.filter { !$0.seen && $0.endsAt <= now && now - $0.endsAt < 12 * Ms.hour }.max { $0.endsAt < $1.endsAt }
    }

    /// The "Vỡ đập!" screen was shown: it covers every visit that is over.
    public mutating func markEndedVisitsSeen(now: Int64) {
        visits.removeAll { $0.endsAt <= now }
    }

    /// Ends a visit early. Protection only gets stronger, so no confirmation. The minutes stay counted.
    public mutating func closeGate(app: String) {
        let key = AppName.key(app)
        allowWindows.removeAll { AppName.key($0.app) == key }
        visits.removeAll { AppName.key($0.app) == key }
    }
}

extension NotificationIds {
    public static func allowMilestone(app: String, minutes: Int) -> String {
        "\(prefix)allow.left\(minutes).\(AppName.key(app) ?? "app")"
    }

    /// Every identifier a visit to `app` may have scheduled.
    public static func visit(app: String) -> [String] {
        [allowMilestone(app: app, minutes: 10), allowMilestone(app: app, minutes: 5)] + allow(app: app)
    }
}

/// The reminders of one visit: 10, 5 and 1 minutes left (only those shorter than the visit) and "Vỡ đập!".
public func visitNotificationSpecs(_ visit: Visit, milestones: Bool) -> [NotificationSpec] {
    var specs: [NotificationSpec] = []
    let seed = stableSeed(visit.app) &+ visit.minutes
    for left in milestones ? milestonesFor(visit.minutes) : [] {
        specs.append(NotificationSpec(
            identifier: left == 1 ? NotificationIds.allowHeadsUp(app: visit.app)
                : NotificationIds.allowMilestone(app: visit.app, minutes: left),
            title: "Còn \(left) phút cho \(visit.app)", body: milestoneLine(minutesLeft: left, seed: seed + left),
            fireAt: visit.endsAt - Int64(left) * Ms.minute))
    }
    specs.append(NotificationSpec(
        identifier: NotificationIds.allowEnd(app: visit.app), title: "Vỡ đập! Hết giờ \(visit.app)",
        body: timeUpLine(minutes: visit.minutes, seed: seed), fireAt: visit.endsAt))
    return specs
}
