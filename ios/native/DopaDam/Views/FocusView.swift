import SwiftUI
import DopaDamCore

/// Tab "Tập trung": the turbine runs while the user studies. The weekly timetable has its own page.
struct FocusView: View {
    @Environment(AppModel.self) private var model
    @State private var minutes = 25
    @State private var label = ""

    private let dialMinutes = 120.0

    var body: some View {
        // Read in the body so a started session redraws at once; the timeline moves the clock.
        let state = model.state
        return NavigationStack {
            TimelineView(.periodic(from: Date(), by: 1)) { timeline in
                content(state: state, now: nowMs(of: timeline.date))
            }
            .toolbar(.hidden, for: .navigationBar)
        }
    }

    private func content(state: AppState, now: Int64) -> some View {
        let tz = deviceTzOffset(at: now)
        let panel = state.studyPanel(now: now, tz: tz)
        let status = state.studyStatus(now: now, tz: tz)
        let endsAt = status.endsAt ?? now
        let running = panel.active && endsAt > now
        let session = state.manualStudy.filter { $0.start <= now && now < $0.end }.max { $0.end < $1.end }
        let total = max(1, endsAt - (session?.start ?? (endsAt - 25 * 60_000)))
        let progress = running ? 1 - Double(endsAt - now) / Double(total) : Double(minutes) / dialMinutes
        return TabPage(title: "Tập trung") {
            VStack(spacing: Theme.Space.sm) {
                TurbineDial(progress: progress, spin: running ? 0.55 : 0.04, motion: model.motionAllowed)
                    .animation(.damLevel, value: progress)
                    .frame(maxWidth: 250)
                Text(running ? countdownText(ms: endsAt - now) : "\(minutes) phút")
                    .font(Theme.font(Theme.FontSize.hero, .bold))
                    .foregroundColor(Theme.text)
                    .monospacedDigit()
                    .contentTransition(.numericText(countsDown: running))
                    .animation(.damSnappy, value: running ? (endsAt - now) / 1000 : Int64(minutes))
                    .accessibilityIdentifier("study.clock")
                Text(running ? panel.statusLine : "\(panel.statusLine) Học xong được \(minutes / studyBlockMinutes * kwhStudy) kWh.")
                    .font(Theme.font(Theme.FontSize.small))
                    .foregroundColor(Theme.textMuted)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("study.status")
            }
            .frame(maxWidth: .infinity)
            if running {
                Card("Thêm giờ") {
                    HStack(spacing: Theme.Space.sm) {
                        ForEach(panel.manualMinutes, id: \.self) { m in
                            Chip(text: OverviewText.minuteButton(m), on: false) {
                                model.startStudy(minutes: m, label: status.label ?? "")
                            }
                            .accessibilityIdentifier("study.more.\(m)")
                        }
                    }
                }
                Muted("Trong lúc này tường khóa lâu nhất, chỉ mở ít phút, và mọi thay đổi làm yếu đập đều bị khóa.")
                Button("Kết thúc sớm") {
                    model.request(.stopStudy)
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("study.stop")
            } else {
                HStack(spacing: Theme.Space.sm) {
                    ForEach(panel.manualMinutes, id: \.self) { m in
                        Chip(text: OverviewText.minuteButton(m), on: minutes == m) {
                            withAnimation(.damLevel) { minutes = m }
                        }
                        .accessibilityIdentifier("study.minutes.\(m)")
                    }
                }
                Slider(value: Binding(get: { Double(minutes) }, set: { minutes = Int($0) }), in: 5...dialMinutes, step: 5)
                    .accessibilityIdentifier("study.slider")
                    .accessibilityLabel("Thời lượng học")
                    .accessibilityValue("\(minutes) phút")
                TextField("Học gì? (không bắt buộc)", text: $label)
                    .modifier(DamField())
                Button("Chạy tuabin") {
                    SystemActions.dismissKeyboard()
                    if model.startStudy(minutes: minutes, label: label.trimmingCharacters(in: .whitespacesAndNewlines)) {
                        label = ""
                    }
                }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("study.go")
            }
            Card {
                NavigationLink {
                    ScheduleView()
                } label: {
                    MenuRowLabel(icon: .calendar, title: "Lịch học cố định",
                                 detail: panel.rules.isEmpty ? "Chưa có khung giờ nào" : "\(panel.rules.count) khung giờ mỗi tuần")
                }
                .buttonStyle(PressStyle())
                .accessibilityIdentifier("study.schedule")
            }
        }
        .animation(.damSmooth, value: running)
    }
}

/// Weekly study windows.
struct ScheduleView: View {
    @Environment(AppModel.self) private var model
    @State private var form = StudyRuleForm()

    var body: some View {
        let now = nowMs()
        let panel = model.state.studyPanel(now: now, tz: deviceTzOffset(at: now))
        return SubPage("Lịch học cố định") {
            Muted("Đến giờ là đập tự vào chế độ học. Xóa hoặc rút ngắn khung giờ thì phải xác nhận.")
            Card("Khung giờ hằng tuần") {
                if panel.rules.isEmpty {
                    Muted(OverviewText.noRules)
                } else {
                    ForEach(panel.rules) { row in
                        HStack {
                            BodyText(row.line)
                            Spacer()
                            Button("Xóa") {
                                model.request(.deleteStudyRule(id: row.id))
                            }
                            .font(Theme.font(Theme.FontSize.base, .semibold))
                            .buttonStyle(PressStyle())
                        }
                        .transition(.opacity.combined(with: .move(edge: .top)))
                    }
                }
            }
            .animation(.damSmooth, value: panel.rules.count)
            ruleForm
        }
    }

    private var ruleForm: some View {
        Card("Thêm khung giờ") {
            HStack(spacing: 5) {
                ForEach(1...7, id: \.self) { day in
                    Chip(text: Wording.riskRowLabels[day - 1], on: form.days.contains(day)) {
                        form.toggle(day: day)
                    }
                    .accessibilityIdentifier("schedule.day.\(day)")
                }
            }
            HStack {
                BodyText("Từ")
                Spacer()
                timePickers(hour: $form.startHour, minute: $form.startMinute)
            }
            HStack {
                BodyText("Đến")
                Spacer()
                timePickers(hour: $form.endHour, minute: $form.endMinute)
            }
            TextField("Nhãn (không bắt buộc)", text: $form.label)
                .modifier(DamField())
            if let problem = form.problem {
                Muted(problem)
            }
            Button("Thêm khung giờ") {
                SystemActions.dismissKeyboard()
                withAnimation(.damSmooth) { model.request(.studyRule(form.rule())) }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(form.problem != nil)
            .accessibilityIdentifier("schedule.add")
        }
    }

    private func timePickers(hour: Binding<Int>, minute: Binding<Int>) -> some View {
        HStack(spacing: Theme.Space.xs) {
            Picker("Giờ", selection: hour) {
                ForEach(0..<24, id: \.self) { h in
                    Text(h < 10 ? "0\(h)" : "\(h)").tag(h)
                }
            }
            .pickerStyle(.menu)
            BodyText(":")
            Picker("Phút", selection: minute) {
                ForEach([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55], id: \.self) { m in
                    Text(m < 10 ? "0\(m)" : "\(m)").tag(m)
                }
            }
            .pickerStyle(.menu)
        }
    }
}
