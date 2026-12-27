import Foundation

// "Điện": what the dam earns when an impulse is stopped. Pure rules; the same numbers as Energy.kt on Android.

/// Exits beyond this many a day earn nothing, so opening an app only to leave it does not pay.
public let exitsCounted = 12
public let alternativesCounted = 6
public let kwhExit = 1
public let kwhAlternative = 2
public let kwhStudy = 3
public let studyBlockMinutes = 25

public func energyOf(exits: Int, alternatives: Int, studyMinutes: Double) -> Int {
    min(exits, exitsCounted) * kwhExit + min(alternatives, alternativesCounted) * kwhAlternative + Int(studyMinutes / Double(studyBlockMinutes)) * kwhStudy
}

public enum DamRank: Int, CaseIterable, Sendable {
    case earth, stone, concrete, arch, plant

    public var title: String {
        switch self {
        case .earth: return "Đập đất"
        case .stone: return "Đập đá"
        case .concrete: return "Đập bê tông"
        case .arch: return "Đập vòm"
        case .plant: return "Nhà máy thủy điện"
        }
    }

    public var from: Int {
        switch self {
        case .earth: return 0
        case .stone: return 50
        case .concrete: return 200
        case .arch: return 500
        case .plant: return 1000
        }
    }
}

public struct RankState: Equatable, Sendable {
    public var rank: DamRank
    public var next: DamRank?
    public var total: Int
    /// 0..1 on the way to the next rank.
    public var progress: Double {
        guard let next = next else { return 1 }
        return Double(total - rank.from) / Double(next.from - rank.from)
    }
    public var missing: Int { next.map { $0.from - total } ?? 0 }
}

public func rankOf(_ total: Int) -> RankState {
    let rank = DamRank.allCases.last { total >= $0.from } ?? .earth
    return RankState(rank: rank, next: DamRank(rawValue: rank.rawValue + 1), total: total)
}

/// Energy of the closed days so far, kept because the log itself only goes back 30 days.
public struct EnergyLedger: Codable, Equatable, Sendable {
    public var total: Int
    public var lastDay: String
    public init(total: Int, lastDay: String) {
        self.total = total
        self.lastDay = lastDay
    }
}

/// Adds the days after the ledger's last one and before `today`. A day is added once, when it is over; the
/// running day is always counted live on top.
public func closeDays(_ ledger: EnergyLedger?, days: [(day: String, energy: Int)], today: String) -> EnergyLedger {
    let last = ledger?.lastDay ?? ""
    let fresh = days.filter { $0.day > last && $0.day < today }
    return EnergyLedger(
        total: (ledger?.total ?? 0) + fresh.reduce(0) { $0 + $1.energy },
        lastDay: max(last, fresh.map { $0.day }.max() ?? ""))
}

/// Days in a row, up to and including `today`, on which entertainment stayed within the budget. `used` maps a day
/// key to minutes. Only days since `firstDay` count; without a budget there is nothing to keep, so the answer is 0.
/// `keptFrom` is the oldest day `used` knows: before it, a missing day is not a clean day. A streak that reaches it
/// goes on back to `savedStart`, where it was known to begin.
public func damStreak(used: [String: Int], today: String, firstDay: String, budgetMinutes: Int,
                      keptFrom: String? = nil, savedStart: String? = nil) -> Int {
    guard budgetMinutes > 0, var day = dayNumber(today), let begin = dayNumber(firstDay) else { return 0 }
    let kept = keptFrom.flatMap(dayNumber) ?? begin
    let first = max(begin, kept)
    var streak = 0
    while day >= first && (used[formatLocalDate(localMs: day * Ms.day)] ?? 0) <= budgetMinutes {
        streak += 1
        day -= 1
    }
    if day < first, kept > begin, let start = savedStart.flatMap(dayNumber), start < kept {
        streak += Int(kept - max(start, begin))
    }
    return streak
}

/// The day key `count` days before `day`.
func daysBefore(_ day: String, _ count: Int) -> String {
    guard let number = dayNumber(day) else { return day }
    return formatLocalDate(localMs: (number - Int64(count)) * Ms.day)
}

/// Days since 1970-01-01 of "YYYY-MM-DD"; nil when malformed.
public func dayNumber(_ date: String) -> Int64? {
    let parts = date.split(separator: "-").compactMap { Int64($0) }
    guard parts.count == 3, (1...12).contains(parts[1]), (1...31).contains(parts[2]) else { return nil }
    let y = parts[1] <= 2 ? parts[0] - 1 : parts[0]
    let era = floorDiv(y, 400)
    let yoe = y - era * 400
    let mp = parts[1] > 2 ? parts[1] - 3 : parts[1] + 9
    let doy = (153 * mp + 2) / 5 + parts[2] - 1
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
    return era * 146_097 + doe - 719_468
}

/// What one app or site did over a period.
public struct OpenedMost: Equatable, Sendable, Identifiable {
    public var id: String { object }
    public var object: String
    public var opens: Int
    public var exits: Int
    public var exitRate: Double { opens > 0 ? Double(exits) / Double(opens) : 0 }
    public init(object: String, opens: Int, exits: Int) {
        self.object = object
        self.opens = opens
        self.exits = exits
    }
}

/// Leaving and doing something else both count as turning back.
public func openedMost(_ events: [(object: String, decision: Decision?)], limit: Int = 5) -> [OpenedMost] {
    let groups = Dictionary(grouping: events, by: { $0.object })
    let all = groups.map { object, list in
        OpenedMost(object: object, opens: list.count, exits: list.filter { $0.decision == .exit || $0.decision == .alternative }.count)
    }
    return Array(all.sorted { $0.opens != $1.opens ? $0.opens > $1.opens : $0.object < $1.object }.prefix(limit))
}

// MARK: - Badges

public struct Badge: Equatable, Sendable, Identifiable {
    public var id: String
    public var title: String
    public var detail: String
    public var have: Int
    public var need: Int
    public var earned: Bool { have >= need }
}

/// All from numbers the app already keeps, so nothing has to be awarded at the right moment.
public func badges(total: Int, streak: Int, bestStreak: Int, exits: Int, alternatives: Int, studyMinutes: Int) -> [Badge] {
    let best = max(streak, bestStreak)
    return [
        Badge(id: "first", title: "Viên đá đầu tiên", detail: "Thoát lần đầu", have: exits, need: 1),
        Badge(id: "exit50", title: "Tường vững", detail: "Thoát 50 lần trong 4 tuần", have: exits, need: 50),
        Badge(id: "alt10", title: "Chân tay vận động", detail: "Làm việc khác 10 lần trong 4 tuần", have: alternatives, need: 10),
        Badge(id: "streak3", title: "Ba ngày không tràn", detail: "3 ngày liền trong ngân sách", have: best, need: 3),
        Badge(id: "streak7", title: "Một tuần giữ đập", detail: "7 ngày liền trong ngân sách", have: best, need: 7),
        Badge(id: "streak30", title: "Đập trăm năm", detail: "30 ngày liền trong ngân sách", have: best, need: 30),
        Badge(id: "study300", title: "Tuabin chạy đều", detail: "Học 5 giờ trong 4 tuần", have: studyMinutes, need: 300),
        Badge(id: "plant", title: "Hòa lưới điện quốc gia", detail: "Đạt Nhà máy thủy điện", have: total, need: DamRank.plant.from),
    ]
}
