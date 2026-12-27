import SwiftUI
import DopaDamCore

/// "Cài đặt và hướng dẫn": the Shortcuts automation and the notification permission.
struct GuideView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        SubPage("Cài đặt và hướng dẫn") {
            Card("Thông báo") {
                BodyText(Guide.notificationNote)
                Muted(model.permission.text)
                if let title = Guide.requestButton(model.permission) {
                    Button(title) {
                        model.requestNotificationPermission()
                    }
                    .buttonStyle(PrimaryButtonStyle())
                }
            }
            Card("Lệnh tự động") {
                BodyText(Guide.intro)
            }
            ForEach(Guide.steps) { step in
                StepCard(step: step)
            }
            Card {
                BodyText(Guide.outro)
                Muted(Guide.knownAppsLine)
            }
            Button("Xem lại phần giới thiệu") {
                model.replayIntro = true
            }
            .buttonStyle(SecondaryButtonStyle())
            .accessibilityIdentifier("guide.intro")
        }
    }
}

struct StepCard: View {
    let step: GuideStep

    var body: some View {
        Card {
            HStack(alignment: .top, spacing: Theme.Space.md - 2) {
                Text("\(step.id)")
                    .font(Theme.fixedFont(16))
                    .foregroundColor(Theme.accentText)
                    .frame(width: 32, height: 32)
                    .background(Theme.accent)
                    .clipShape(Circle())
                VStack(alignment: .leading, spacing: 4) {
                    Text(step.title)
                        .font(Theme.font(Theme.FontSize.base, .semibold))
                        .foregroundColor(Theme.text)
                    Muted(step.body)
                }
                Spacer(minLength: 0)
            }
        }
    }
}
