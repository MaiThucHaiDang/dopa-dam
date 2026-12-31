import SwiftUI

/// A section of a page: a rule above it and space hold it together, there is no box. Only something that asks for
/// attention or is running gets a colour, and then it is a solid block.
struct Card<Content: View>: View {
    private let title: String?
    private let color: Color?
    private let content: Content

    init(_ title: String? = nil, color: Color? = nil, @ViewBuilder content: () -> Content) {
        self.title = title
        self.color = color
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.sm + 2) {
            if let title = title { SectionTitle(title) }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, color == nil ? 0 : Theme.Space.md)
        .padding(.top, Theme.Space.md)
        .padding(.bottom, color == nil ? Theme.Space.sm : Theme.Space.md)
        .background(color ?? .clear)
        .clipShape(RoundedRectangle(cornerRadius: color == nil ? 0 : Theme.Radius.md))
        .overlay(alignment: .top) {
            if color == nil { Rectangle().fill(Theme.border).frame(height: 1) }
        }
    }
}

/// Everything that is pressed gives way a little, fast, and comes back on a spring.
struct PressEffect: ViewModifier {
    var pressed: Bool

    func body(content: Content) -> some View {
        content
            .scaleEffect(pressed ? 0.97 : 1)
            .opacity(pressed ? 0.85 : 1)
            .animation(pressed ? .easeOut(duration: 0.1) : .damSnappy, value: pressed)
    }
}

/// For rows and tiles that draw themselves.
struct PressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .modifier(PressEffect(pressed: configuration.isPressed))
    }
}

/// Filled button: the one main choice.
struct PrimaryButtonStyle: ButtonStyle {
    var color: Color = Theme.text
    var ink: Color = Theme.bg
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Theme.font(Theme.FontSize.large, .bold))
            .foregroundColor(isEnabled ? ink : Theme.textFaint)
            .multilineTextAlignment(.center)
            .padding(.horizontal, Theme.Space.sm)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(isEnabled ? color : Theme.surfaceRaised)
            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.md))
            .contentShape(Rectangle())
            .modifier(PressEffect(pressed: configuration.isPressed))
    }
}

/// Outlined button for the other choices.
struct SecondaryButtonStyle: ButtonStyle {
    var fill: Color = .clear
    var ink: Color = Theme.text
    var line: Color = Theme.textFaint
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Theme.font(Theme.FontSize.base, .semibold))
            .foregroundColor(isEnabled ? ink : ink.opacity(0.6))
            .multilineTextAlignment(.center)
            .padding(.horizontal, Theme.Space.sm)
            .frame(maxWidth: .infinity, minHeight: 50)
            .background(fill)
            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.md))
            .overlay(RoundedRectangle(cornerRadius: Theme.Radius.md).stroke(line, lineWidth: 1))
            .contentShape(Rectangle())
            .modifier(PressEffect(pressed: configuration.isPressed))
    }
}

/// Section heading.
struct SectionTitle: View {
    private let text: String
    private let color: Color

    init(_ text: String, color: Color = Theme.text) {
        self.text = text
        self.color = color
    }

    var body: some View {
        Text(text)
            .font(Theme.font(Theme.FontSize.large, .semibold))
            .foregroundColor(color)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// Muted body text.
struct Muted: View {
    private let text: String
    private let color: Color

    init(_ text: String, color: Color = Theme.textMuted) {
        self.text = text
        self.color = color
    }

    var body: some View {
        Text(text)
            .font(Theme.font(Theme.FontSize.small))
            .foregroundColor(color)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// Normal body text.
struct BodyText: View {
    private let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(text)
            .font(Theme.font(Theme.FontSize.base))
            .foregroundColor(Theme.text)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// A tab's page: a big title and a scrolling column.
struct TabPage<Content: View>: View {
    private let title: String
    private let content: Content

    init(title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.md - 2) {
                Text(title)
                    .font(Theme.font(Theme.FontSize.title, .bold))
                    .foregroundColor(Theme.text)
                    .accessibilityAddTraits(.isHeader)
                content
            }
            .padding(.horizontal, Theme.Space.md + 2)
            .padding(.top, Theme.Space.md)
            .padding(.bottom, Theme.Space.lg)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.bg.ignoresSafeArea())
        // Content scrolls under the status bar otherwise, and the clock is drawn over the text.
        .safeAreaInset(edge: .top, spacing: 0) {
            Color.clear
                .frame(height: 0)
                .background(Theme.bg.ignoresSafeArea(edges: .top))
        }
    }
}

/// A pushed page: the system's bar, so the swipe back follows the finger.
struct SubPage<Content: View>: View {
    private let title: String
    private let content: Content

    init(_ title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.md - 2) {
                content
            }
            .padding(.horizontal, Theme.Space.md + 2)
            .padding(.top, Theme.Space.sm)
            .padding(.bottom, Theme.Space.lg)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.bg.ignoresSafeArea())
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Two or three views of one tab: words on a line, the one shown is underlined and the underline slides.
struct Segments: View {
    var options: [String]
    @Binding var selection: Int
    @Namespace private var thumb

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options.indices, id: \.self) { i in
                Button {
                    withAnimation(.damSnappy) { selection = i }
                } label: {
                    Text(options[i])
                        .font(Theme.font(20, .semibold))
                        .foregroundColor(i == selection ? Theme.text : Theme.textMuted)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .overlay(alignment: .bottom) {
                            if i == selection {
                                Rectangle()
                                    .fill(Theme.text)
                                    .frame(height: 3)
                                    .matchedGeometryEffect(id: "thumb", in: thumb)
                            }
                        }
                }
                .buttonStyle(PressStyle())
                .accessibilityAddTraits(i == selection ? .isSelected : [])
            }
        }
        .background(alignment: .bottom) { Rectangle().fill(Theme.border).frame(height: 1) }
    }
}

/// A water-filled bar; a change flows from the old value.
struct LevelBar: View {
    var level: Double
    var color: Color = Theme.accent

    var body: some View {
        Rectangle()
            .fill(Theme.surfaceRaised)
            .overlay(alignment: .leading) {
                Rectangle()
                    .fill(color)
                    .scaleEffect(x: max(0.001, min(1, level)), y: 1, anchor: .leading)
                    .opacity(level > 0 ? 1 : 0)
            }
            .frame(height: 6)
            .animation(.damLevel, value: level)
            .accessibilityHidden(true)
    }
}

/// One choice among a few.
struct Chip: View {
    var text: String
    var on: Bool
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(text)
                .font(Theme.font(Theme.FontSize.small, .semibold))
                .foregroundColor(Theme.text)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(maxWidth: .infinity, minHeight: 40)
                .background(on ? Theme.accentSoft : .clear)
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.md))
                .overlay(RoundedRectangle(cornerRadius: Theme.Radius.md).stroke(on ? Theme.accent : Theme.textFaint, lineWidth: 1))
                .animation(.damSnappy, value: on)
        }
        .buttonStyle(PressStyle())
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// A number with − and +.
struct StepperRow: View {
    var label: String
    var value: Int
    var range: ClosedRange<Int>
    var step: Int
    var id: String
    var onChange: (Int) -> Void

    var body: some View {
        HStack(spacing: Theme.Space.sm) {
            BodyText(label)
            Spacer(minLength: Theme.Space.xs)
            button("−", "Giảm \(label)", "\(id).minus", enabled: value > range.lowerBound) { onChange(max(range.lowerBound, value - step)) }
            Text("\(value)")
                .font(Theme.font(Theme.FontSize.large, .semibold))
                .foregroundColor(Theme.text)
                .monospacedDigit()
                .contentTransition(.numericText())
                .frame(minWidth: 44)
                .animation(.damSnappy, value: value)
                .accessibilityIdentifier(id)
            button("+", "Tăng \(label)", "\(id).plus", enabled: value < range.upperBound) { onChange(min(range.upperBound, value + step)) }
        }
    }

    private func button(_ sign: String, _ spoken: String, _ id: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(sign)
                .font(Theme.fixedFont(22, .semibold))
                .foregroundColor(enabled ? Theme.text : Theme.textFaint)
                .frame(width: 42, height: 42)
                .background(Theme.surfaceRaised)
                .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.md))
        }
        .accessibilityLabel(spoken)
        .buttonStyle(PressStyle())
        .disabled(!enabled)
        .accessibilityIdentifier(id)
    }
}

/// A row of a menu: title, current value, arrow.
struct MenuRowLabel: View {
    var title: String
    var detail: String
    var warn = false

    var body: some View {
        HStack(spacing: Theme.Space.md - 2) {
            VStack(alignment: .leading, spacing: 2) {
                BodyText(title)
                Text(detail)
                    .font(Theme.font(Theme.FontSize.small))
                    .foregroundColor(warn ? Theme.danger : Theme.textMuted)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right")
                .font(.system(size: 14, weight: .semibold))
                .foregroundColor(Theme.textFaint)
        }
        .padding(.vertical, 6)
        .contentShape(Rectangle())
    }
}

/// A text field on the raised colour.
struct DamField: ViewModifier {
    func body(content: Content) -> some View {
        content
            .font(Theme.font(Theme.FontSize.base))
            .foregroundColor(Theme.text)
            .padding(.horizontal, Theme.Space.md - 2)
            .padding(.vertical, Theme.Space.sm + 4)
            .background(Theme.surfaceRaised)
            .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.md, style: .continuous))
    }
}

/// The error message, shown over the top of the screen until the user dismisses it. It hangs off the root view
/// as a plain overlay, not as an alert, because an alert is dropped when a sheet is closing in the same moment
/// (a confirmed change that fails sets the error and closes the confirmation together).
struct ErrorBanner: View {
    let title: String
    let message: String
    let dismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.sm) {
            Text(title)
                .font(Theme.font(Theme.FontSize.large, .bold))
                .foregroundColor(Theme.text)
                .accessibilityIdentifier("error.title")
            Text(message)
                .font(Theme.font(Theme.FontSize.base))
                .foregroundColor(Theme.text)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("error.message")
            Button {
                dismiss()
            } label: {
                Text("Đã hiểu")
            }
            .buttonStyle(PrimaryButtonStyle())
            .accessibilityIdentifier("error.dismiss")
        }
        .padding(Theme.Space.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surfaceRaised)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.lg, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Theme.Radius.lg, style: .continuous)
                .stroke(Theme.danger, lineWidth: 1))
        .padding(.horizontal, Theme.Space.md)
        .padding(.top, Theme.Space.sm)
    }
}
