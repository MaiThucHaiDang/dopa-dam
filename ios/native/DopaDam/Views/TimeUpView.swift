import SwiftUI
import DopaDamCore

/// After the flood: the time chosen with Vào is over.
struct TimeUpView: View {
    @Environment(AppModel.self) private var model
    let visit: Visit
    @State private var burstOver = false

    var body: some View {
        let now = nowMs()
        let dam = model.state.damSummary(now: now, tz: deviceTzOffset(at: now))
        let motion = model.motionAllowed
        return ZStack {
            Theme.bg.ignoresSafeArea()
            VStack(spacing: 0) {
                RebuildingDam(motion: motion, delay: motion ? 0.75 : 0)
                    .ignoresSafeArea(edges: .top)
                VStack(spacing: 10) {
                    Text("Hết giờ \(visit.app)")
                        .font(Theme.font(Theme.FontSize.title, .bold))
                        .foregroundColor(Theme.text)
                        .multilineTextAlignment(.center)
                        .accessibilityIdentifier("timeup.title")
                    Text(timeUpLine(minutes: visit.minutes, seed: Int(visit.endsAt / 1000)))
                        .font(Theme.font(Theme.FontSize.base))
                        .foregroundColor(Theme.textMuted)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                    if dam.budgetMinutes > 0 {
                        LevelBar(level: dam.level, color: dam.level >= 1 ? Theme.danger : Theme.accent)
                            .padding(.top, 6)
                        Muted("Hôm nay \(dam.usedMinutes) / \(dam.budgetMinutes) phút")
                    }
                    Button("Lên bờ") {
                        model.finishTimeUp(goHome: true)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .padding(.top, 6)
                    .accessibilityIdentifier("timeup.home")
                    Button("Tập trung 25 phút luôn") {
                        model.startStudy(minutes: 25, label: "")
                        model.selectedTab = .focus
                        model.finishTimeUp(goHome: false)
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("timeup.focus")
                }
                .padding(.horizontal, Theme.Space.lg)
                .padding(.vertical, Theme.Space.md)
            }
            if motion && !burstOver {
                Burst(title: "Hết giờ \(visit.app)", haptics: model.state.prefs.haptics)
            }
        }
        .task {
            try? await Task.sleep(for: .seconds(burstSeconds))
            burstOver = true
        }
    }
}
