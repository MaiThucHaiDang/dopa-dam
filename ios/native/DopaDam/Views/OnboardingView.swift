import SwiftUI
import DopaDamCore

/// First start: what the dam is, how much water a day, the Shortcuts set-up and the notifications.
struct OnboardingView: View {
    @Environment(AppModel.self) private var model
    @State private var step = 0
    @State private var budget = 90.0
    /// The slider was moved. A replay that only taps through changes nothing.
    @State private var chosen = false
    @State private var forward = true

    private let steps = 4

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                page
                    .id(step)
                    .transition(model.motionAllowed
                        ? .asymmetric(insertion: .offset(x: forward ? 60 : -60).combined(with: .opacity),
                                      removal: .offset(x: forward ? -60 : 60).combined(with: .opacity))
                        : .opacity)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            footer
        }
        .background(Theme.bg.ignoresSafeArea())
        // Swipe from the left edge goes back a step, as everywhere else.
        .gesture(DragGesture(minimumDistance: 30).onEnded { drag in
            if drag.startLocation.x < 40 && drag.translation.width > 60 && step > 0 { go(step - 1) }
        })
        .onAppear {
            budget = Double(min(180, max(15, model.state.settings.budgetMinutes)))
        }
    }

    @ViewBuilder
    private var page: some View {
        switch step {
        case 0:
            VStack(spacing: 0) {
                DamScene(level: 0.55, power: 0.7, spinning: true, mood: .stern, motion: model.motionAllowed)
                VStack(alignment: .leading, spacing: 10) {
                    heading("Xây đập chắn dòng dopamine")
                    BodyText("Mỗi lần bạn mở một app giải trí, một bức tường đá rơi xuống và Hải Ly hỏi: để làm gì? Quay đầu thì được điện. Vẫn vào thì đập mở đúng số phút bạn chọn.")
                }
                .padding(.horizontal, Theme.Space.lg)
                .padding(.vertical, Theme.Space.md)
            }
        case 1:
            scrolling("Mỗi ngày bao nhiêu nước?", "Tổng số phút giải trí bạn cho phép mình. Quá vạch thì đập khó tính hẳn lên, chứ không khóa cứng.") {
                DamScene(level: budget / 180, power: 0.5, spinning: false, mood: budget > 150 ? .panic : .stern,
                         motion: model.motionAllowed)
                    .frame(height: 210)
                    .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.lg, style: .continuous))
                Text(budgetText)
                    .font(Theme.font(Theme.FontSize.hero, .bold))
                    .foregroundColor(Theme.text)
                    .monospacedDigit()
                    .contentTransition(.numericText())
                    .animation(.damSnappy, value: budget)
                    .frame(maxWidth: .infinity)
                    .accessibilityIdentifier("onboarding.budget")
                Slider(value: Binding(get: { budget }, set: { budget = $0; chosen = true }), in: 15...180, step: 15)
                Muted(budget <= 45 ? "Quyết tâm đấy. Hải Ly nể." : budget <= 105 ? "Vừa đủ thở. Đa số bắt đầu ở đây." : "Hơi nhiều, nhưng có vạch vẫn hơn không.")
            }
        case 2:
            scrolling("Dạy Phím tắt gõ cửa đập", "iPhone không cho app thường chặn app khác. Làm một lần cho mỗi app muốn canh; xem lại trong Tôi, Cài đặt và hướng dẫn.") {
                ForEach(Guide.steps) { StepCard(step: $0) }
                Muted(Guide.outro)
            }
        default:
            scrolling("Để Hải Ly gọi được bạn", Guide.notificationNote) {
                Beaver(mood: model.permission == .granted ? .happy : .stern, motion: model.motionAllowed)
                    .frame(width: 180)
                    .frame(maxWidth: .infinity)
                Muted(model.permission.text)
                if let title = Guide.requestButton(model.permission) {
                    Button(title) {
                        model.requestNotificationPermission()
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("onboarding.notify")
                }
            }
        }
    }

    /// Before the slider is moved, the budget as it is: it may lie outside the slider.
    private var budgetText: String {
        let current = model.state.settings.budgetMinutes
        if chosen || !model.state.onboarded { return "\(Int(budget)) phút" }
        return current == 0 ? "Đang tắt" : "\(current) phút"
    }

    private func heading(_ text: String) -> some View {
        Text(text)
            .font(Theme.font(Theme.FontSize.title, .bold))
            .foregroundColor(Theme.text)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func scrolling<Content: View>(_ title: String, _ detail: String, @ViewBuilder content: () -> Content) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                heading(title)
                Muted(detail)
                content()
            }
            .padding(Theme.Space.lg)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var footer: some View {
        VStack(spacing: 10) {
            HStack(spacing: 7) {
                ForEach(0..<steps, id: \.self) { i in
                    Capsule()
                        .fill(i <= step ? Theme.accent : Theme.border)
                        .frame(width: i == step ? 24 : 7, height: 7)
                }
            }
            Button(step == steps - 1 ? "Vào nhà máy" : "Tiếp tục") {
                if step == 1 && (chosen || !model.state.onboarded) { model.setFirstBudget(Int(budget)) }
                if step == steps - 1 { model.finishIntro() } else { go(step + 1) }
            }
            .buttonStyle(PrimaryButtonStyle())
            .accessibilityIdentifier("onboarding.next")
            Button("Bỏ qua") {
                model.finishIntro()
            }
            .font(Theme.font(Theme.FontSize.small, .semibold))
            .foregroundColor(Theme.textMuted)
            .frame(minHeight: 32)
            .buttonStyle(PressStyle())
            .accessibilityIdentifier("onboarding.skip")
        }
        .padding(.horizontal, Theme.Space.lg)
        .padding(.vertical, Theme.Space.sm)
    }

    private func go(_ target: Int) {
        forward = target > step
        withAnimation(.damSmooth) { step = target }
    }
}
