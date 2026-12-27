import SwiftUI
import DopaDamCore

/// The tabs stay alive underneath; the introduction, "Vỡ đập!" and the wall lie over them.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        let covered = model.flow != nil || model.timeUp != nil || showIntro
        ZStack {
            Theme.bg.ignoresSafeArea()
            MainTabsView()
                .environment(\.damCovered, covered)
                .accessibilityHidden(covered)
            if showIntro {
                OnboardingView()
                    .transition(.opacity)
                    .zIndex(1)
            }
            if let visit = model.timeUp {
                TimeUpView(visit: visit)
                    .transition(.asymmetric(insertion: .opacity, removal: .recede(motion: model.motionAllowed)))
                    .zIndex(2)
            }
            if let flow = model.flow {
                WarningView(flow: flow)
                    // Opaque from the first frame: the app behind must not show.
                    .transition(.asymmetric(insertion: .identity, removal: .recede(motion: model.motionAllowed)))
                    .zIndex(3)
            }
        }
        .animation(.damSmooth, value: showIntro)
        .animation(.damSmooth, value: model.timeUp)
        .animation(.damSmooth, value: model.flow == nil)
        .tint(Theme.accent)
        .onAppear {
            model.sceneDidBecomeActive()
        }
        .onChange(of: scenePhase) { _, newPhase in
            switch newPhase {
            case .active:
                model.sceneDidBecomeActive()
            case .background:
                model.sceneDidEnterBackground()
            default:
                break
            }
        }
        // A visit may end while DopaDam is on screen.
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                if scenePhase == .active { model.checkTimeUp() }
            }
        }
        .sheet(isPresented: confirmBinding) {
            ConfirmSheet()
        }
        .overlay(alignment: .top) {
            ZStack {
                if let message = model.errorMessage {
                    ErrorBanner(title: Wording.errorTitle, message: message) {
                        model.errorMessage = nil
                    }
                    .transition(.move(edge: .top).combined(with: .opacity))
                }
            }
            .animation(.damSmooth, value: model.errorMessage)
        }
    }

    private var showIntro: Bool {
        (!model.state.onboarded || model.replayIntro) && model.flow == nil && model.timeUp == nil
    }

    private var confirmBinding: Binding<Bool> {
        Binding(
            get: { model.pendingChange != nil },
            set: { shown in
                if !shown { model.cancelPendingChange() }
            })
    }
}

/// How a full screen goes away: it shrinks a little around its centre, rounds its corners, blurs and turns
/// see-through, over the sharp page behind. Pushed pages keep the system's own interactive swipe.
private struct Recede: ViewModifier {
    var amount: Double

    func body(content: Content) -> some View {
        content
            .mask {
                RoundedRectangle(cornerRadius: 40 * amount, style: .continuous).ignoresSafeArea()
            }
            .scaleEffect(1 - 0.2 * amount)
            .blur(radius: 6 * amount)
            .opacity(1 - amount)
    }
}

extension AnyTransition {
    static func recede(motion: Bool) -> AnyTransition {
        motion ? .modifier(active: Recede(amount: 1), identity: Recede(amount: 0)) : .opacity
    }
}

private struct DamCoveredKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// Another screen lies over this one: its animations stand still.
    var damCovered: Bool {
        get { self[DamCoveredKey.self] }
        set { self[DamCoveredKey.self] = newValue }
    }
}
