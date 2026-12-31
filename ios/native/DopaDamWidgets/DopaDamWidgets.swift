import ActivityKit
import SwiftUI
import WidgetKit

@main
struct DopaDamWidgets: WidgetBundle {
    var body: some Widget {
        VisitActivity()
    }
}

/// A visit on the lock screen and in the Dynamic Island. Nothing here needs the app: the countdown and the water
/// run by themselves from the two dates, and after the end the activity turns stale and says so.
struct VisitActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: DamActivityAttributes.self) { context in
            LockScreenView(app: context.attributes.app, range: range(context.attributes), over: context.isStale)
                .activityBackgroundTint(Theme.slab)
                .activitySystemActionForegroundColor(Theme.accent)
        } dynamicIsland: { context in
            let range = range(context.attributes)
            let over = context.isStale
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    DamIconView(icon: .dam, size: 34, color: over ? Theme.danger : Theme.accent)
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Countdown(range: range, over: over, size: 26)
                        .frame(width: 96, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(over ? "Vỡ đập!" : context.attributes.app)
                        .font(Theme.fixedFont(16, .semibold))
                        .foregroundColor(Theme.text)
                        .lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    WaterBar(range: range, over: over)
                        .padding(.horizontal, 4)
                }
            } compactLeading: {
                DamIconView(icon: .dam, size: 20, color: over ? Theme.danger : Theme.accent)
            } compactTrailing: {
                Countdown(range: range, over: over, size: 14)
                    .frame(width: 46, alignment: .trailing)
            } minimal: {
                ProgressView(timerInterval: range, countsDown: true) {
                    EmptyView()
                } currentValueLabel: {
                    DamIconView(icon: .dam, size: 12, color: Theme.accent)
                }
                .progressViewStyle(.circular)
                .tint(over ? Theme.danger : Theme.accent)
            }
            .keylineTint(Theme.accent)
        }
    }

    private func range(_ attributes: DamActivityAttributes) -> ClosedRange<Date> {
        attributes.startedAt...max(attributes.startedAt, attributes.endsAt)
    }
}

private struct Countdown: View {
    let range: ClosedRange<Date>
    let over: Bool
    let size: CGFloat

    var body: some View {
        Group {
            if over {
                Text("0:00")
            } else {
                Text(timerInterval: range, countsDown: true)
            }
        }
        .font(Theme.fixedFont(size))
        .monospacedDigit()
        .multilineTextAlignment(.trailing)
        .foregroundColor(over ? Theme.danger : Theme.accent)
    }
}

/// The water behind the gate, draining with the time.
private struct WaterBar: View {
    let range: ClosedRange<Date>
    let over: Bool

    var body: some View {
        if over {
            Rectangle().fill(Theme.siltLight).frame(height: 8)
        } else {
            ProgressView(timerInterval: range, countsDown: true) {
                EmptyView()
            } currentValueLabel: {
                EmptyView()
            }
            .progressViewStyle(.linear)
            .tint(Theme.accent)
        }
    }
}

private struct LockScreenView: View {
    let app: String
    let range: ClosedRange<Date>
    let over: Bool

    var body: some View {
        VStack(spacing: 10) {
            HStack(spacing: 12) {
                DamIconView(icon: .dam, size: 36, color: over ? Theme.danger : Theme.accent)
                VStack(alignment: .leading, spacing: 2) {
                    Text(over ? "Vỡ đập! Hết giờ" : "Cửa xả đang mở")
                        .font(Theme.fixedFont(16, .semibold))
                        .foregroundColor(Theme.text)
                    Text(app)
                        .font(Theme.fixedFont(13, .regular))
                        .foregroundColor(Theme.textMuted)
                        .lineLimit(1)
                }
                Spacer(minLength: 8)
                Countdown(range: range, over: over, size: 32)
                    .frame(width: 112, alignment: .trailing)
            }
            WaterBar(range: range, over: over)
        }
        .padding(16)
    }
}
