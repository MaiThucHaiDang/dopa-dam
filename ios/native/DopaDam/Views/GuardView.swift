import SwiftUI
import DopaDamCore

/// Tab "Canh giữ": what the dam holds back, and when it should hold harder.
struct GuardView: View {
    @Environment(AppModel.self) private var model
    @State private var view = 0

    var body: some View {
        let state = model.state
        let now = nowMs()
        let tz = deviceTzOffset(at: now)
        return TabPage(title: "Canh giữ") {
            Segments(options: ["Ứng dụng", "Giờ nguy cơ"], selection: $view)
            ZStack(alignment: .top) {
                if view == 0 {
                    apps(state.appsSeen()).transition(.opacity)
                } else {
                    risk(state.riskCard(now: now, tz: tz)).transition(.opacity)
                }
            }
        }
    }

    private func apps(_ apps: [AppUsage]) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.md - 2) {
            Card {
                HStack(spacing: Theme.Space.md) {
                    Beaver(mood: apps.isEmpty ? .sleepy : .stern, motion: model.motionAllowed)
                        .frame(width: 76)
                    VStack(alignment: .leading, spacing: 4) {
                        BodyText("iPhone để Phím tắt gõ cửa đập.")
                        Muted("Mỗi app cần canh có một lệnh tự động riêng. App nào đã gọi đập thì hiện ở dưới.")
                    }
                }
                Button("Cách thêm một app") {
                    model.mePath = [.guide]
                    model.selectedTab = .me
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("guard.add")
            }
            if apps.isEmpty {
                Card { Muted("Chưa có app nào gọi đập. Làm theo hướng dẫn rồi mở app đó một lần.") }
            } else {
                Card("App đã gõ cửa") {
                    ForEach(apps) { app in
                        HStack(spacing: Theme.Space.md - 2) {
                            Text(String(app.name.prefix(1)).uppercased())
                                .font(Theme.fixedFont(18))
                                .foregroundColor(Theme.accent)
                                .frame(width: 42, height: 42)
                                .background(Theme.accentSoft)
                                .clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
                            VStack(alignment: .leading, spacing: 2) {
                                BodyText(app.name)
                                Muted(appUsageLine(app))
                            }
                        }
                        .accessibilityElement(children: .contain)
                    }
                }
            }
        }
    }

    private func risk(_ card: RiskCard) -> some View {
        Card("Giờ nguy cơ") {
            Muted(card.subtitle)
            HeatmapView(card: card)
            BodyText(card.suggestionText)
                .accessibilityIdentifier("stats.risk.suggestion")
            if let suggestion = card.suggestion, card.canAddWindow {
                Button("Tăng cản trở trong khung này") {
                    withAnimation(.damSmooth) { model.request(.addRiskWindow(suggestion.asWindow())) }
                }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("stats.risk.add")
            }
            if card.windows.isEmpty {
                Muted(OverviewText.noWindows)
            } else {
                ForEach(card.windows) { row in
                    HStack {
                        BodyText(row.line)
                            .accessibilityIdentifier("stats.risk.window")
                        Spacer()
                        Button("Gỡ") {
                            model.request(.removeRiskWindow(id: row.id))
                        }
                        .font(Theme.font(Theme.FontSize.base, .semibold))
                        .buttonStyle(PressStyle())
                        .accessibilityIdentifier("stats.risk.remove")
                    }
                    .transition(.opacity.combined(with: .move(edge: .top)))
                }
            }
        }
        .animation(.damSmooth, value: card.windows.count)
    }
}

/// 7 rows (Monday first) of 24 hours, one square per hour; the shade is `intensity`.
struct HeatmapView: View {
    let card: RiskCard
    @State private var selected: String = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 0) {
                Text("")
                    .frame(width: 24)
                ForEach([0, 6, 12, 18], id: \.self) { hour in
                    Text("\(hour)")
                        .font(Theme.fixedFont(10, .regular))
                        .foregroundColor(Theme.textFaint)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            ForEach(card.cells.indices, id: \.self) { row in
                HStack(spacing: 2) {
                    Text(card.rowLabels[row])
                        .font(Theme.fixedFont(10, .regular))
                        .foregroundColor(Theme.textFaint)
                        .frame(width: 22, alignment: .leading)
                    ForEach(card.cells[row].indices, id: \.self) { hour in
                        cell(card.cells[row][hour])
                    }
                }
            }
            if !selected.isEmpty {
                Muted(selected)
                    .padding(.top, Theme.Space.xs)
            }
        }
    }

    private func cell(_ cell: RiskCellView) -> some View {
        RoundedRectangle(cornerRadius: 3)
            .fill(cell.intensity > 0 ? Theme.accent.opacity(cell.intensity) : Theme.surfaceRaised)
            .frame(maxWidth: .infinity)
            .aspectRatio(1, contentMode: .fit)
            .onTapGesture {
                selected = cell.label
            }
            .accessibilityElement()
            .accessibilityLabel(cell.label)
            .accessibilityAddTraits(.isButton)
    }
}
