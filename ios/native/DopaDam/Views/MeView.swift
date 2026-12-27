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
                        Muted("\(dam.totalEnergy) kWh · giữ đập \(dam.streak) ngày")
                    }
                }
            }
            Card {
                row(.badges, .medal, "Huy hiệu", "\(badgeList.filter { $0.earned }.count) / \(badgeList.count) đã đạt", "me.badges")
            }
            Card {
                row(.friction, .sliders, "Mức cản trở",
                    settings.budgetMinutes > 0 ? "Ngân sách \(settings.budgetMinutes) phút mỗi ngày" : "Chưa đặt ngân sách", "me.friction")
                row(.effects, .timer, "Đếm giờ và hiệu ứng", "Màn hình khóa, mốc báo, rung, chuyển động", "me.effects")
                row(.guide, .key, "Cài đặt và hướng dẫn", denied ? "Chưa bật thông báo" : "Lệnh tự động trong Phím tắt",
                    "me.guide", warn: denied)
                row(.data, .archive, "Bảo vệ và dữ liệu", "Nhật ký nằm trên máy này", "me.data")
                row(.about, .info, "Giới thiệu", "DopaDam \(AboutView.version)", "me.about")
            }
        }
    }

    private func row(_ route: MeRoute, _ icon: DamIcon, _ title: String, _ detail: String, _ id: String,
                     warn: Bool = false) -> some View {
        NavigationLink(value: route) {
            MenuRowLabel(icon: icon, title: title, detail: detail, warn: warn)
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
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12, alignment: .top), GridItem(.flexible(), alignment: .top)], spacing: 12) {
                ForEach(list) { badge in tile(badge) }
            }
        }
    }

    private func tile(_ badge: Badge) -> some View {
        Card(color: badge.earned ? Theme.powerSoft : Theme.surface) {
            DamIconView(icon: .medal, size: 26, color: badge.earned ? Theme.accentText : Theme.textFaint)
                .frame(width: 46, height: 46)
                .background(badge.earned ? Theme.power : Theme.surfaceRaised)
                .clipShape(RoundedRectangle(cornerRadius: 15, style: .continuous))
            Text(badge.title)
                .font(Theme.font(Theme.FontSize.small, .semibold))
                .foregroundColor(Theme.text)
                .lineLimit(2, reservesSpace: true)
            Text(badge.detail)
                .font(Theme.font(Theme.FontSize.caption))
                .foregroundColor(Theme.textMuted)
                .lineLimit(3, reservesSpace: true)
            if badge.earned {
                Text("Đã đạt")
                    .font(Theme.font(Theme.FontSize.caption, .bold))
                    .foregroundColor(Theme.power)
            } else {
                LevelBar(level: Double(badge.have) / Double(max(1, badge.need)), color: Theme.power)
            }
        }
        .accessibilityElement(children: .combine)
    }
}
