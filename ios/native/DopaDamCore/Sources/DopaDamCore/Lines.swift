import Foundation

// What Hải Ly says. Strict and a little funny; it teases the habit, never the person. Same texts as Lines.kt.

private func pick(_ list: [String], _ seed: Int) -> String {
    let n = list.count
    return list[((seed % n) + n) % n]
}

private let firstLines = [
    "Đập đang đóng. Có việc gì thì nói.",
    "Khoan đã. Tay bạn mở, hay bạn mở?",
    "Nước còn trong hồ. Để yên cho nó ở đó nhé.",
    "Kiểm tra định kỳ: bạn vào đây tìm gì?",
    "Trạm gác số 1. Xin trình bày lý do.",
]
private let againLines = [
    "Lại là bạn à. Đập nhớ mặt rồi đấy.",
    "Vừa nãy cũng nói vào một chút thôi mà.",
    "Từ lần trước tới giờ, trong đó chưa có gì mới đâu.",
    "Ngón tay này cần được nghỉ phép.",
]
private let manyLines = [
    "Lần thứ %d. Tường dày thêm một lớp rồi.",
    "Lần thứ %d trong một giờ. Hải Ly bắt đầu ghi sổ.",
    "Lần thứ %d. Đập không mệt. Bạn mệt chưa?",
    "Lần thứ %d. Uống ngụm nước đi, nước thật ấy.",
]
private let studyingLines = [
    "Đang giờ học. Đập khóa hai lớp.",
    "Bài còn đó, lướt để sau. Hải Ly canh giúp.",
    "Tuabin đang chạy nhờ bạn học. Đừng để mất điện.",
]
private let overLines = [
    "Hồ đầy tới đỉnh rồi. Thêm nữa là tràn.",
    "Ngân sách hôm nay hết. Đập xin phép khó tính.",
]

/// The line on the wall when an app is opened. `count` includes this time.
public func warningLine(count: Int, studying: Bool, overBudget: Bool, seed: Int) -> String {
    if studying { return pick(studyingLines, seed) }
    if overBudget { return pick(overLines, seed) }
    if count <= 1 { return pick(firstLines, seed) }
    if count <= 3 { return pick(againLines, seed) }
    return pick(manyLines, seed).replacingOccurrences(of: "%d", with: String(count))
}

/// The same number for the same text, on every launch (`String.hashValue` is not).
public func stableSeed(_ text: String) -> Int {
    text.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) & 0x7FFF_FFFF }
}

private let timeUpLines = [
    "Đã bảo %d phút là %d phút.",
    "%d phút vừa rồi trôi theo dòng nước.",
    "Hết %d phút. Hải Ly đếm từng giây, không sai đâu.",
    "%d phút thôi mà đập đã vỡ. Mai xây dày hơn.",
    "Hết giờ. Xin mời lên bờ.",
    "Còn muốn xem nữa? Đập thì không muốn.",
]

public func timeUpLine(minutes: Int, seed: Int) -> String {
    pick(timeUpLines, seed).replacingOccurrences(of: "%d", with: String(minutes))
}

private let milestoneLines = ["Nước đang rút.", "Liệu mà thu xếp.", "Xem nốt đi rồi lên bờ.", "Hải Ly đã cầm sẵn chìa khóa."]

/// The reminder while an app is open: 10, 5 and 1 minutes left.
public func milestoneLine(minutesLeft: Int, seed: Int) -> String {
    minutesLeft <= 1 ? "Phút cuối. Đập sắp đóng." : pick(milestoneLines, seed)
}

/// Under the picture on the first tab. `level` is used / budget.
public func lakeLine(level: Double, studying: Bool, hasBudget: Bool) -> String {
    if studying { return "Tuabin đang chạy hết công suất." }
    if !hasBudget { return "Chưa đặt ngân sách nên hồ không có vạch." }
    if level <= 0 { return "Hồ lặng như gương. Giữ thế nhé." }
    if level < 0.35 { return "Nước thấp, đập nhàn." }
    if level < 0.7 { return "Nước đang lên. Vẫn trong tầm kiểm soát." }
    if level < 1 { return "Gần tới vạch đỏ rồi đấy." }
    return "Tràn đập! Hôm nay thế là đủ."
}

/// Minutes left at which a reminder comes, for a visit of `total` minutes.
public func milestonesFor(_ total: Int) -> [Int] { [10, 5, 1].filter { $0 < total } }

/// "12:05", or "1:02:05" from an hour.
public func countdownText(ms: Int64) -> String {
    let s = max(0, (ms + 999) / 1000)
    let hours = s / 3600
    let minutes = s % 3600 / 60
    let seconds = s % 60
    let ss = pad2(Int(seconds))
    return hours > 0 ? "\(hours):\(pad2(Int(minutes))):\(ss)" : "\(minutes):\(ss)"
}
