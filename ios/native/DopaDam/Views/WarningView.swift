import SwiftUI
import DopaDamCore

/// The wall in front of an app and everything that follows from the choice. Thoát is big and works from the
/// first frame, before the stones have landed; Vào is small and locked for a while.
struct WarningView: View {
    @Environment(AppModel.self) private var model
    let flow: WarningFlow
    @State private var plaqueShown = false

    var body: some View {
        let motion = model.motionAllowed
        ZStack {
            if onWall {
                wallScreen(motion: motion)
                    .transition(.opacity)
            } else {
                resultScreen(motion: motion)
                    .transition(.opacity)
            }
        }
        .animation(.damSmooth, value: onWall)
    }

    private var onWall: Bool {
        switch flow.phase {
        case .question, .chooseMinutes, .chooseActivity: return true
        default: return false
        }
    }

    // MARK: The wall

    private func wallScreen(motion: Bool) -> some View {
        ZStack {
            WallStage(opening: model.opening, openedAt: model.openedAt,
                      breathUntil: Date(timeIntervalSince1970: Double(flow.context.shownAt) / 1000 + Double(flow.context.lockSeconds)),
                      motion: motion, haptics: model.state.prefs.haptics)
            GeometryReader { geometry in
                VStack(spacing: 12) {
                    status
                    // The crest and the guard are up here.
                    Color.clear.frame(height: max(0, geometry.size.height * 0.2 - 62))
                    ScrollView {
                        plaque
                            .opacity(plaqueShown || !motion ? 1 : 0)
                            .offset(y: plaqueShown || !motion ? 0 : -14)
                    }
                    .scrollBounceBehavior(.basedOnSize)
                    buttons
                }
                .padding(.horizontal, Theme.Space.md + 2)
                .padding(.vertical, Theme.Space.sm)
            }
            // Fades as the wall leaves.
            .opacity(model.opening == nil ? 1 : 0)
            .animation(.easeOut(duration: 0.12), value: model.opening)
            .allowsHitTesting(model.opening == nil)
        }
        .onAppear {
            withAnimation(.easeOut(duration: 0.28).delay(0.38)) { plaqueShown = true }
        }
    }

    private var status: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(flow.context.metaLine)
                .font(Theme.font(Theme.FontSize.small, .semibold))
                .foregroundColor(Theme.text)
                .accessibilityIdentifier("warning.meta")
            Text(flow.context.budgetLine)
                .font(Theme.font(Theme.FontSize.caption))
                .foregroundColor(Theme.textMuted)
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        // The guard stands on the right of the crest.
        .padding(.trailing, 108)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .shadow(color: Theme.slab, radius: 4)
    }

    private var plaque: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch flow.phase {
            case .chooseMinutes: minutesChoice
            case .chooseActivity: activityChoice
            default: question
            }
        }
        .modifier(SlabStyle())
        .animation(.damSmooth, value: flow.phase)
    }

    @ViewBuilder
    private var question: some View {
        let context = flow.context
        (Text("Bạn mở ") + Text(context.app).foregroundColor(Theme.accent) + Text(" để làm gì?"))
            .font(Theme.font(Theme.FontSize.title, .bold))
            .foregroundColor(Theme.text)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("warning.headline")
        Text(warningLine(count: context.countThisHour, studying: context.studyActive, overBudget: context.budget.over,
                         seed: stableSeed(context.eventId)))
            .font(Theme.font(Theme.FontSize.base))
            .foregroundColor(Theme.textMuted)
            .fixedSize(horizontal: false, vertical: true)
        if let study = context.studyLine {
            Text(study)
                .font(Theme.font(Theme.FontSize.small))
                .foregroundColor(Theme.text)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(Theme.accentSoft)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        if let risk = context.riskLine {
            Text(risk)
                .font(Theme.font(Theme.FontSize.small))
                .foregroundColor(Theme.power)
                .fixedSize(horizontal: false, vertical: true)
        }
        TimelineView(.periodic(from: Date(), by: 1)) { timeline in
            ZStack {
                if context.lockSecondsLeft(now: nowMs(of: timeline.date)) > 0 {
                    Breath(motion: model.motionAllowed)
                        .transition(.opacity)
                }
            }
        }
    }

    @ViewBuilder
    private var minutesChoice: some View {
        SectionTitle(Wording.allowQuestion)
        Muted("Hết giờ là đập vỡ, không gia hạn.")
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible())], spacing: 10) {
            ForEach(flow.context.allowOptions, id: \.self) { minutes in
                Button(formatMinutes(minutes)) {
                    model.enter(minutes: minutes)
                }
                .buttonStyle(SecondaryButtonStyle(fill: Theme.accentSoft))
                .accessibilityIdentifier("warning.minutes.\(minutes)")
            }
        }
    }

    @ViewBuilder
    private var activityChoice: some View {
        SectionTitle(Wording.alternativeHeadline)
        ForEach(flow.context.activities, id: \.self) { name in
            let on = name == flow.activity
            Button {
                withAnimation(.damSnappy) { model.selectActivity(name) }
            } label: {
                HStack {
                    Text(name)
                        .foregroundColor(on ? Theme.accent : Theme.text)
                    Spacer()
                    Image(systemName: "checkmark")
                        .foregroundColor(Theme.accent)
                        .opacity(on ? 1 : 0)
                }
                .padding(.horizontal, Theme.Space.sm)
            }
            .buttonStyle(SecondaryButtonStyle(fill: on ? Theme.accentSoft : Theme.surfaceRaised))
            .accessibilityIdentifier("warning.activity.\(name)")
            .accessibilityAddTraits(on ? .isSelected : [])
        }
        HStack(spacing: 10) {
            stepButton("−", "warning.less") { model.setActivityMinutes(flow.activityMinutes - 1) }
            Text(flow.activityMinutesText)
                .font(Theme.font(Theme.FontSize.base, .semibold))
                .foregroundColor(Theme.text)
                .contentTransition(.numericText())
                .animation(.damSnappy, value: flow.activityMinutes)
                .frame(maxWidth: .infinity)
            stepButton("+", "warning.more") { model.setActivityMinutes(flow.activityMinutes + 1) }
        }
        Button("\(Wording.startActivityButton) · thưởng \(kwhAlternative) kWh") {
            model.startActivity()
        }
        .buttonStyle(PrimaryButtonStyle(color: Theme.power))
        .accessibilityIdentifier("warning.start-activity")
    }

    private func stepButton(_ sign: String, _ id: String, action: @escaping () -> Void) -> some View {
        Button(sign, action: action)
            .buttonStyle(SecondaryButtonStyle())
            .frame(width: 72)
            .accessibilityLabel(sign == "+" ? "Thêm một phút" : "Bớt một phút")
            .accessibilityIdentifier(id)
    }

    private var buttons: some View {
        VStack(spacing: 10) {
            Button {
                model.exitWarning()
            } label: {
                Text(Wording.exitButton)
                    .font(Theme.font(24, .bold))
                    .frame(minHeight: 64)
            }
            .buttonStyle(PrimaryButtonStyle())
            .accessibilityIdentifier("warning.exit")
            HStack(spacing: 10) {
                if flow.phase == .question {
                    Button(Wording.alternativeLink) {
                        withAnimation(.damSmooth) { model.openAlternative() }
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("warning.alternative")
                } else {
                    Button(Wording.backButton) {
                        withAnimation(.damSmooth) { model.backInWarning() }
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("warning.back")
                }
                gate
                    .frame(maxWidth: 130)
            }
        }
        .modifier(SlabStyle())
        // The buttons stay on screen whatever the text size; the plaque above scrolls.
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }

    /// "Vào": the gate fills while the wait runs.
    private var gate: some View {
        TimelineView(.periodic(from: Date(), by: 0.5)) { timeline in
            let now = nowMs(of: timeline.date)
            let lock = Double(flow.context.lockSeconds)
            let filled = lock > 0 ? 1 - Double(flow.context.lockRemainingMs(now: now)) / 1000 / lock : 1
            let open = flow.canEnter(now: now)
            Button {
                withAnimation(.damSmooth) { model.openEnterChoices() }
            } label: {
                Text(flow.enterButtonTitle(now: now))
                    .font(Theme.font(Theme.FontSize.base, .semibold))
                    .foregroundColor(open ? Theme.text : Theme.textFaint)
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .background(alignment: .bottom) {
                        ZStack(alignment: .bottom) {
                            Theme.surfaceRaised
                            Color(hex: 0x14607F)
                                .scaleEffect(x: 1, y: max(0.001, min(1, filled)), anchor: .bottom)
                                .animation(.linear(duration: 0.5), value: filled)
                        }
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Theme.stoneLight.opacity(0.35), lineWidth: 1))
            }
            .buttonStyle(PressStyle())
            .disabled(!open)
            .accessibilityIdentifier("warning.enter")
        }
    }

    // MARK: Results

    private func resultScreen(motion: Bool) -> some View {
        VStack(spacing: 0) {
            if case .activity = flow.phase {
                Color.clear.frame(height: 0)
            } else {
                DamScene(level: sceneLevel, power: 0.6, spinning: false, mood: .happy, motion: motion)
                    .ignoresSafeArea(edges: .top)
            }
            ScrollView {
                VStack(spacing: Theme.Space.md) {
                    switch flow.phase {
                    case .allowed: allowed
                    case .activity(let name, let minutes, _): activityTimer(name: name, minutes: minutes, motion: motion)
                    default: exited
                    }
                }
                .padding(Theme.Space.lg)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            .fixedSize(horizontal: false, vertical: !isActivity)
        }
        .background(Theme.bg.ignoresSafeArea())
    }

    private var isActivity: Bool {
        if case .activity = flow.phase { return true }
        return false
    }

    private var sceneLevel: Double {
        let budget = flow.context.budget
        return budget.budgetMinutes > 0 ? budget.usedMinutes / Double(budget.budgetMinutes) : 0.4
    }

    private func bigText(_ text: String) -> some View {
        Text(text)
            .font(Theme.font(Theme.FontSize.title, .bold))
            .foregroundColor(Theme.text)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder
    private var allowed: some View {
        bigText(flow.allowedLine ?? "")
            .accessibilityIdentifier("warning.allowed")
        Muted("Đồng hồ đang chạy. Hết giờ là đập vỡ.")
        Button(AppWording.homeButton) {
            model.finishWarning(goHome: true)
        }
        .buttonStyle(PrimaryButtonStyle())
    }

    @ViewBuilder
    private var exited: some View {
        bigText(Wording.exitedTitle)
        BodyText(Wording.exitedBody)
        Button(AppWording.homeButton) {
            model.finishWarning(goHome: true)
        }
        .buttonStyle(PrimaryButtonStyle())
    }

    private func activityTimer(name: String, minutes: Int, motion: Bool) -> some View {
        TimelineView(.periodic(from: Date(), by: 0.5)) { timeline in
            let now = nowMs(of: timeline.date)
            let finished = flow.activityFinished(now: now)
            var progress = 1.0
            if case .activity(_, let total, let endsAt) = flow.phase, total > 0 {
                progress = 1 - Double(max(0, endsAt - now)) / Double(total * 60_000)
            }
            return VStack(spacing: Theme.Space.md) {
                bigText(finished ? Wording.activityDoneTitle : Wording.restTitle)
                BodyText(name)
                TurbineDial(progress: progress, spin: finished ? 0.08 : 0.5, motion: motion)
                    .animation(.linear(duration: 0.5), value: progress)
                    .frame(maxWidth: 230)
                if finished {
                    BodyText(Wording.activityDoneBody)
                } else {
                    Text(flow.activityClock(now: now) ?? "")
                        .font(Theme.font(56, .bold))
                        .foregroundColor(Theme.accent)
                        .monospacedDigit()
                        .contentTransition(.numericText(countsDown: true))
                        .animation(.damSnappy, value: now / 1000)
                        .accessibilityIdentifier("warning.clock")
                    Muted(Wording.activityTimerNote)
                }
                Button(AppWording.doneButton) {
                    model.finishWarning(goHome: false)
                }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("warning.done")
            }
        }
    }
}

/// A smooth slab set into the wall: dark enough that text on it never fights with the stones.
struct SlabStyle: ViewModifier {
    func body(content: Content) -> some View {
        content
            .padding(.horizontal, 18)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.slab.opacity(0.95))
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).stroke(Theme.stoneLight.opacity(0.4), lineWidth: 1.5))
    }
}

/// Four seconds in, four seconds out, with the lake behind the wall.
private struct Breath: View {
    var motion: Bool

    var body: some View {
        DamTimeline(motion: motion) { t, _ in
            let phase = motion ? t.truncatingRemainder(dividingBy: 8) : 0
            let grow = 0.25 + 0.75 * (1 - cos(phase * .pi / 4)) / 2
            HStack(spacing: 12) {
                ZStack {
                    Circle().fill(Theme.accent.opacity(0.18))
                    Circle().fill(Theme.accent).scaleEffect(grow)
                }
                .frame(width: 32, height: 32)
                Text(phase < 4 ? "Hít vào…" : "Thở ra…")
                    .font(Theme.font(Theme.FontSize.base))
                    .foregroundColor(Theme.textMuted)
            }
        }
    }
}
