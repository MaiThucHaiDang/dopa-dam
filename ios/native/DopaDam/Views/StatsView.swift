import SwiftUI
import DopaDamCore

/// Tab "Thống kê": the week at a glance, or the charts.
struct StatsView: View {
    @Environment(AppModel.self) private var model
    @State private var view = 0

    var body: some View {
        let state = model.state
        let now = nowMs()
        let tz = deviceTzOffset(at: now)
        let dam = state.damSummary(now: now, tz: tz)
        return TabPage(title: "Thống kê") {
            Segments(options: ["Tổng quan", "Biểu đồ"], selection: $view)
            ZStack(alignment: .top) {
                if view == 0 {
                    VStack(alignment: .leading, spacing: Theme.Space.md - 2) {
                        weekCard(dam)
                        progressCard(state.weeklyProgressCard(now: now, tz: tz))
                        openedCard(state.openedMostApps(now: now))
                    }
                    .transition(.opacity)
                } else {
                    let days = state.dayStats(days: 14, now: now, tz: tz)
                    VStack(alignment: .leading, spacing: Theme.Space.md - 2) {
                        Card(ChartText.title) {
                            StackedBarsView(days: days)
                        }
                        Card("Phút giải trí đã cho vào") {
                            MinuteBarsView(days: days, budget: dam.budgetMinutes)
                        }
                    }
                    .transition(.opacity)
                }
            }
        }
    }

    private func weekCard(_ dam: DamSummary) -> some View {
        Card("Bảy ngày qua") {
            HStack(spacing: 0) {
                ForEach(dam.week) { day in
                    let before = day.day < dam.firstDay
                    let level = dam.budgetMinutes > 0 ? Double(day.minutes) / Double(dam.budgetMinutes) : 0
                    VStack(spacing: 6) {
                        Tank(level: before ? 0 : max(0.04, min(1, level)), over: level > 1)
                            .frame(width: 30, height: 74)
                        Text(day.name)
                            .font(Theme.fixedFont(12, .semibold))
                            .foregroundColor(before ? Theme.textFaint : Theme.textMuted)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(dam.week.map { "\($0.name): \($0.minutes) phút" }.joined(separator: ", "))
            BodyText(dam.budgetMinutes <= 0 ? "Đặt ngân sách mỗi ngày trong Tôi, Mức cản trở để giữ chuỗi ngày."
                : dam.streak == 0 ? "Hôm nay tràn đập rồi. Mai xây lại."
                : "Giữ đập \(dam.streak) ngày liền. Dài nhất: \(dam.bestStreak) ngày.")
        }
    }

    private func progressCard(_ card: ProgressCard) -> some View {
        Card(card.title) {
            Muted(card.subtitle)
            ForEach(card.rows.indices, id: \.self) { index in
                let row = card.rows[index]
                VStack(alignment: .leading, spacing: Theme.Space.xs) {
                    BodyText(row.label)
                    Text(row.text)
                        .font(Theme.font(Theme.FontSize.base, .semibold))
                        .foregroundColor(Theme.accent)
                        .fixedSize(horizontal: false, vertical: true)
                    Muted(row.comparison)
                }
            }
        }
    }

    private func openedCard(_ most: [OpenedMost]) -> some View {
        Card("Hay gõ cửa nhất") {
            if most.isEmpty { Muted("Chưa có lần nào. Đập đang buồn ngủ.") }
            let top = max(1, most.map { $0.opens }.max() ?? 1)
            ForEach(most) { item in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        BodyText(item.object)
                        Spacer(minLength: Theme.Space.sm)
                        Muted("\(item.opens) lần · quay đầu \(Int(item.exitRate * 100))%")
                    }
                    LevelBar(level: Double(item.opens) / Double(top))
                }
            }
        }
    }
}

/// One day of the week as a water tank.
private struct Tank: View {
    var level: Double
    var over: Bool

    var body: some View {
        RoundedRectangle(cornerRadius: 8, style: .continuous)
            .fill(Theme.surfaceRaised)
            .overlay(alignment: .bottom) {
                VStack(spacing: 0) {
                    Rectangle().fill(Theme.foam.opacity(0.8)).frame(height: 2)
                    Rectangle().fill(over ? Theme.danger : Theme.accent)
                }
                .scaleEffect(x: 1, y: max(0.001, level), anchor: .bottom)
                .opacity(level > 0 ? 1 : 0)
            }
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            .animation(.damLevel, value: level)
    }
}

/// Stacked bars of the last days: Thoát, Vào, Làm việc khác, Chưa chọn from the bottom up.
struct StackedBarsView: View {
    let days: [DayStat]
    private let chartHeight: CGFloat = 140
    @State private var grown = false

    var body: some View {
        let top = chartMax(days)
        return VStack(alignment: .leading, spacing: Theme.Space.sm) {
            HStack(alignment: .bottom, spacing: 3) {
                ForEach(days) { day in
                    VStack(spacing: 0) {
                        segment(day.undecided, top: top, color: Theme.textFaint)
                        segment(day.alternative, top: top, color: Theme.power)
                        segment(day.enter, top: top, color: Theme.danger)
                        segment(day.exit, top: top, color: Theme.accent)
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: chartHeight, alignment: .bottom)
                }
            }
            .scaleEffect(x: 1, y: grown ? 1 : 0.02, anchor: .bottom)
            .onAppear { withAnimation(.damLevel) { grown = true } }
            DayLabels(days: days)
            LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading), GridItem(.flexible(), alignment: .leading)], spacing: 4) {
                legend(ChartText.exit, Theme.accent)
                legend(ChartText.enter, Theme.danger)
                legend(ChartText.alternative, Theme.power)
                legend(ChartText.undecided, Theme.textFaint)
            }
        }
    }

    private func segment(_ count: Int, top: Int, color: Color) -> some View {
        Rectangle()
            .fill(color)
            .frame(height: CGFloat(count) / CGFloat(top) * chartHeight)
    }

    private func legend(_ text: String, _ color: Color) -> some View {
        HStack(spacing: Theme.Space.xs + 2) {
            RoundedRectangle(cornerRadius: 3)
                .fill(color)
                .frame(width: 11, height: 11)
            Text(text)
                .font(Theme.font(Theme.FontSize.caption))
                .foregroundColor(Theme.textMuted)
        }
    }
}

/// Every other day, so the dates never shrink to nothing.
private struct DayLabels: View {
    let days: [DayStat]

    var body: some View {
        HStack(spacing: 3) {
            ForEach(Array(days.enumerated()), id: \.element.id) { index, day in
                Color.clear
                    .frame(maxWidth: .infinity)
                    .frame(height: 14)
                    .overlay {
                        if (days.count - 1 - index) % 3 == 0 {
                            Text(day.label)
                                .font(Theme.fixedFont(10, .regular))
                                .foregroundColor(Theme.textFaint)
                                .fixedSize()
                        }
                    }
            }
        }
    }
}

/// Minutes let through per day, with the budget line.
private struct MinuteBarsView: View {
    let days: [DayStat]
    let budget: Int
    private let chartHeight: CGFloat = 110

    var body: some View {
        let top = max(1, budget, days.map { $0.grantedMinutes }.max() ?? 0)
        return VStack(alignment: .leading, spacing: Theme.Space.sm) {
            ZStack(alignment: .bottom) {
                HStack(alignment: .bottom, spacing: 3) {
                    ForEach(days) { day in
                        RoundedRectangle(cornerRadius: 3)
                            .fill(budget > 0 && day.grantedMinutes > budget ? Theme.danger : Theme.accent)
                            .frame(maxWidth: .infinity)
                            .frame(height: max(2, CGFloat(day.grantedMinutes) / CGFloat(top) * chartHeight))
                    }
                }
                if budget > 0 {
                    Rectangle()
                        .fill(Theme.power)
                        .frame(height: 1.5)
                        .offset(y: -CGFloat(budget) / CGFloat(top) * chartHeight)
                }
            }
            .frame(height: chartHeight + 4, alignment: .bottom)
            DayLabels(days: days)
            if budget > 0 { Muted("Vạch vàng là ngân sách \(budget) phút.") }
        }
    }
}
