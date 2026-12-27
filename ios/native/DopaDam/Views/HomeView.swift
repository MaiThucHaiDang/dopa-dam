import SwiftUI
import DopaDamCore

/// Tab "Đập": the picture says how the day is going; below it only what matters right now.
struct HomeView: View {
    @Environment(AppModel.self) private var model

    /// "Thoát" energy a good day brings; at this much every window of the powerhouse is lit.
    private let brightDay = 12.0

    var body: some View {
        // Read in the body so a change redraws at once; the timeline only moves the clock.
        let state = model.state
        return TimelineView(.periodic(from: Date(), by: 20)) { timeline in
            page(state: state, now: nowMs(of: timeline.date))
        }
    }

    private func page(state: AppState, now: Int64) -> some View {
        let tz = deviceTzOffset(at: now)
        let dam = state.damSummary(now: now, tz: tz)
        let today = state.todaySummary(now: now, tz: tz)
        let study = state.studyPanel(now: now, tz: tz)
        let apps = state.appsSeen()
        let mood: Mood = apps.isEmpty ? .sleepy : dam.level >= 1 ? .panic
            : (study.active || (dam.energyToday > 0 && dam.level < 0.5)) ? .happy : .stern
        return GeometryReader { geometry in
            let top = geometry.safeAreaInsets.top
            let sceneHeight = max((geometry.size.height + top) * 0.5, 300)
            ScrollView {
                VStack(spacing: 0) {
                    hero(dam: dam, studying: study.active, mood: mood, apps: apps.count, top: top)
                        .frame(height: sceneHeight)
                        // Half speed while the page scrolls, and a little fainter.
                        .visualEffect { content, proxy in
                            let y = proxy.frame(in: .scrollView).minY
                            return content
                                .offset(y: y < 0 ? -y * 0.5 : 0)
                                .opacity(y < 0 ? max(0.35, 1 + y / sceneHeight) : 1)
                        }
                    sheet(dam: dam, today: today, study: study, noApps: apps.isEmpty, now: now)
                        .offset(y: -22)
                        .padding(.bottom, -22)
                }
            }
            .ignoresSafeArea(edges: .top)
            .overlay(alignment: .top) {
                LinearGradient(colors: [Theme.bg.opacity(0.85), Theme.bg.opacity(0)], startPoint: .top, endPoint: .bottom)
                    .frame(height: top + 8)
                    .ignoresSafeArea(edges: .top)
                    .allowsHitTesting(false)
            }
        }
        .background(Theme.bg.ignoresSafeArea())
    }

    private func hero(dam: DamSummary, studying: Bool, mood: Mood, apps: Int, top: CGFloat) -> some View {
        ZStack(alignment: .topLeading) {
            DamScene(level: dam.level, power: Double(dam.energyToday) / brightDay, spinning: studying, mood: mood,
                     motion: model.motionAllowed)
            VStack(alignment: .leading, spacing: 4) {
                guardChip(studying ? "Tuabin đang chạy" : apps == 0 ? "Đập chưa canh app nào" : "Đập đang canh \(apps) app",
                          on: apps > 0 || studying)
                HStack(alignment: .lastTextBaseline, spacing: 4) {
                    Text("\(dam.usedMinutes)")
                        .font(Theme.fixedFont(52))
                        .foregroundColor(dam.level >= 1 ? Theme.danger : Theme.text)
                        .contentTransition(.numericText())
                        .animation(.damSmooth, value: dam.usedMinutes)
                    Text(dam.budgetMinutes > 0 ? "/ \(dam.budgetMinutes) phút" : "phút")
                        .font(Theme.fixedFont(17, .semibold))
                        .foregroundColor(Theme.textMuted)
                }
                .padding(.top, 6)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(dam.budgetMinutes > 0 ? "Hôm nay \(dam.usedMinutes) / \(dam.budgetMinutes) phút" : "Hôm nay \(dam.usedMinutes) phút")
                .accessibilityIdentifier("home.used")
                Text(lakeLine(level: dam.level, studying: studying, hasBudget: dam.budgetMinutes > 0))
                    .font(Theme.fixedFont(14, .regular))
                    .foregroundColor(Theme.foam)
                    .shadow(color: Theme.slab, radius: 6)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: 170, alignment: .leading)
            }
            .padding(.horizontal, Theme.Space.md + 2)
            .padding(.top, top + 8)
        }
    }

    private func guardChip(_ text: String, on: Bool) -> some View {
        HStack(spacing: 8) {
            Circle().fill(on ? Theme.accent : Theme.danger).frame(width: 8, height: 8)
            Text(text)
                .font(Theme.fixedFont(12, .semibold))
                .foregroundColor(Theme.text)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(Theme.slab.opacity(0.72))
        .clipShape(Capsule())
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("home.guard")
    }

    private func sheet(dam: DamSummary, today: TodaySummary, study: StudyPanel, noApps: Bool, now: Int64) -> some View {
        VStack(alignment: .leading, spacing: Theme.Space.md - 2) {
            if noApps {
                Card("Còn một bước nữa", color: Theme.dangerSoft) {
                    Muted("Chưa app nào gọi đập. Tạo lệnh tự động trong Phím tắt thì tường mới rơi được.")
                    Button("Xem cách làm") {
                        model.mePath = [.guide]
                        model.selectedTab = .me
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("home.setup")
                }
            }
            OpenGates()
            HStack(spacing: 10) {
                figure(.bolt, "\(dam.energyToday)", "kWh hôm nay", Theme.power, "home.energy")
                figure(.dam, "\(dam.streak)", "ngày giữ đập", Theme.accent, "home.streak")
                figure(.wall, "\(today.exits + today.alternatives)/\(today.warnings)", "lần quay đầu", Theme.stoneLight, "home.turned")
            }
            if study.active {
                Card(color: Theme.accentSoft) {
                    HStack(spacing: Theme.Space.md) {
                        DamIconView(icon: .turbine, size: 34)
                        BodyText(study.statusLine)
                        Spacer(minLength: 0)
                        Button("Xem") { model.selectedTab = .focus }
                            .font(Theme.font(Theme.FontSize.base, .bold))
                            .buttonStyle(PressStyle())
                            .accessibilityIdentifier("home.focus.open")
                    }
                }
            } else {
                Button("Tập trung 25 phút") {
                    if model.startStudy(minutes: 25, label: "") { model.selectedTab = .focus }
                }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("home.focus")
            }
            rankCard(dam)
        }
        .padding(.horizontal, Theme.Space.md + 2)
        .padding(.top, Theme.Space.lg - 4)
        .padding(.bottom, Theme.Space.lg)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.bg)
        .clipShape(UnevenRoundedRectangle(topLeadingRadius: 28, topTrailingRadius: 28, style: .continuous))
        .animation(.damSmooth, value: study.active)
    }

    private func figure(_ icon: DamIcon, _ value: String, _ label: String, _ tint: Color, _ id: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            DamIconView(icon: icon, color: tint)
            Text(value)
                .font(Theme.font(24, .bold))
                .foregroundColor(Theme.text)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .contentTransition(.numericText())
                .animation(.damSmooth, value: value)
            Text(label)
                .font(Theme.font(Theme.FontSize.caption, .semibold))
                .foregroundColor(Theme.textMuted)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Theme.surface)
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(value) \(label)")
        .accessibilityIdentifier(id)
    }

    private func rankCard(_ dam: DamSummary) -> some View {
        let rank = dam.rank
        return Card {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    BodyText(rank.rank.title)
                    Muted(rank.next.map { "Còn \(rank.missing) kWh nữa lên \($0.title)" } ?? "Cấp cao nhất. Cả vùng có điện nhờ bạn.")
                }
                Spacer(minLength: Theme.Space.sm)
                Button("Huy hiệu") {
                    model.mePath = [.badges]
                    model.selectedTab = .me
                }
                .font(Theme.font(Theme.FontSize.small, .bold))
                .buttonStyle(PressStyle())
                .accessibilityIdentifier("home.badges")
            }
            LevelBar(level: rank.progress, color: Theme.power)
        }
    }
}

/// Apps the user let through and that still have time left.
private struct OpenGates: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let state = model.state
        return TimelineView(.periodic(from: Date(), by: 1)) { timeline in
            let now = nowMs(of: timeline.date)
            let visits = state.runningVisits(now: now)
            ZStack {
                if !visits.isEmpty {
                    Card("Cửa xả đang mở", color: Theme.accentSoft) {
                        ForEach(visits, id: \.app) { visit in
                            HStack(spacing: Theme.Space.sm) {
                                BodyText(visit.app)
                                Spacer(minLength: Theme.Space.xs)
                                Text(countdownText(ms: visit.endsAt - now))
                                    .font(Theme.font(Theme.FontSize.large, .bold))
                                    .foregroundColor(visit.endsAt - now <= 60_000 ? Theme.danger : Theme.accent)
                                    .monospacedDigit()
                                    .contentTransition(.numericText(countsDown: true))
                                    .animation(.damSnappy, value: (visit.endsAt - now) / 1000)
                                Button("Đóng") {
                                    withAnimation(.damSmooth) { model.closeGate(app: visit.app) }
                                }
                                .font(Theme.font(Theme.FontSize.small, .bold))
                                .foregroundColor(Theme.text)
                                .padding(.horizontal, 12)
                                .frame(minHeight: 36)
                                .background(Theme.surfaceRaised)
                                .clipShape(Capsule())
                                .buttonStyle(PressStyle())
                                .accessibilityIdentifier("home.close.\(visit.app)")
                            }
                            .transition(.opacity.combined(with: .move(edge: .top)))
                        }
                    }
                    .transition(.opacity)
                }
            }
            .animation(.damSmooth, value: visits.map { $0.app })
        }
    }
}
