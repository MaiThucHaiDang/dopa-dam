import SwiftUI
import DopaDamCore

/// Tab "Tôi": a short menu; every setting lives on its own page.
struct MeView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        NavigationStack(path: Binding(get: { model.mePath }, set: { model.mePath = $0 })) {
            menu
                .toolbar(.hidden, for: .navigationBar)
                .navigationTitle("Tôi")
                .navigationDestination(for: MeRoute.self) { route in
                    switch route {
                    case .badges: BadgesView()
                    case .friction: FrictionView()
                    case .effects: EffectsView()
                    case .guide: GuideView()
                    case .data: DataView()
                    case .about: AboutView()
                    }
                }
        }
    }

    private var menu: some View {
        let now = nowMs()
        let dam = model.state.damSummary(now: now, tz: deviceTzOffset(at: now))
        let settings = model.state.settings
        let denied = model.permission != .granted
        let badgeList = dam.badgeList
        return TabPage(title: "Tôi") {
            Card {
                HStack(spacing: Theme.Space.md) {
                    Beaver(mood: denied ? .sleepy : .happy, motion: model.motionAllowed)
                        .frame(width: 84)
                    VStack(alignment: .leading, spacing: 4) {
                        SectionTitle(dam.rank.rank.title)
                        Muted("\(dam.totalEnergy) kWh, giữ đập \(dam.streak) ngày")
                    }
                }
            }
            Card {
                row(.badges, "Huy hiệu", "\(badgeList.filter { $0.earned }.count) / \(badgeList.count) đã đạt", "me.badges")
            }
            Card {
                row(.friction, "Mức cản trở",
                    settings.budgetMinutes > 0 ? "Ngân sách \(settings.budgetMinutes) phút mỗi ngày" : "Chưa đặt ngân sách", "me.friction")
                row(.effects, "Đếm giờ và hiệu ứng", "Màn hình khóa, mốc báo, rung, chuyển động", "me.effects")
                row(.guide, "Cài đặt và hướng dẫn", denied ? "Chưa bật thông báo" : "Lệnh tự động trong Phím tắt",
                    "me.guide", warn: denied)
                row(.data, "Bảo vệ và dữ liệu", "Nhật ký nằm trên máy này", "me.data")
                row(.about, "Giới thiệu", "DopaDam \(AboutView.version)", "me.about")
            }
        }
    }

    private func row(_ route: MeRoute, _ title: String, _ detail: String, _ id: String,
                     warn: Bool = false) -> some View {
        NavigationLink(value: route) {
            MenuRowLabel(title: title, detail: detail, warn: warn)
        }
        .buttonStyle(PressStyle())
        .accessibilityIdentifier(id)
    }
}

struct BadgesView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let now = nowMs()
        let dam = model.state.damSummary(now: now, tz: deviceTzOffset(at: now))
        let rank = dam.rank
        let list = dam.badgeList.sorted { $0.earned && !$1.earned }
        return SubPage("Huy hiệu") {
            Card(rank.rank.title) {
                LevelBar(level: rank.progress, color: Theme.power)
                Muted(rank.next.map { "\(dam.totalEnergy) / \($0.from) kWh tới \($0.title)" } ?? "\(dam.totalEnergy) kWh. Cấp cao nhất.")
                Muted("Mỗi lần Thoát 1 kWh (tối đa 12 lần một ngày), làm việc khác 2 kWh, mỗi 25 phút học 3 kWh.")
            }
            ForEach(list) { badge in line(badge) }
        }
    }

    private func line(_ badge: Badge) -> some View {
        Card {
            HStack(alignment: .firstTextBaseline) {
                Text(badge.title)
                    .font(Theme.font(Theme.FontSize.large, .semibold))
                    .foregroundColor(badge.earned ? Theme.power : Theme.text)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: Theme.Space.sm)
                Muted(badge.earned ? "Đã đạt" : "\(badge.have) / \(badge.need)")
            }
            Muted(badge.detail)
            if !badge.earned {
                LevelBar(level: Double(badge.have) / Double(max(1, badge.need)), color: Theme.power)
            }
        }
        .accessibilityElement(children: .combine)
    }
}
