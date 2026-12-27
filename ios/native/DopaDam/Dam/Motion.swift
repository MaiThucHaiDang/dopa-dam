import SwiftUI
import UIKit

// Time, curves and haptics. Everything that moves asks `AppModel.motionAllowed` whether it may.
// The curves are the same everywhere: things fall with ease-in and come to rest with ease-out or a spring
// without bounce.

func clamp01(_ x: Double) -> Double { min(1, max(0, x)) }
/// Progress 0..1 of the part [from, to] of a longer animation.
func part(_ t: Double, _ from: Double, _ to: Double) -> Double { clamp01((t - from) / (to - from)) }
func easeOut(_ x: Double) -> Double { 1 - (1 - x) * (1 - x) * (1 - x) }
func easeIn(_ x: Double) -> Double { x * x }
func mix(_ a: Double, _ b: Double, _ t: Double) -> Double { a + (b - a) * t }

extension Animation {
    /// Screens and states changing: interruptible, settles without a bounce.
    static let damSmooth = Animation.smooth(duration: 0.35)
    /// Small controls: a thumb sliding, a button coming back up.
    static let damSnappy = Animation.snappy(duration: 0.28, extraBounce: 0)
    /// Levels moving from the old value to the new one.
    static let damLevel = Animation.smooth(duration: 0.9)
}

/// Runs `content` every frame with the seconds since it appeared and the frame's date. It stops while the view is
/// not on screen. Without motion it draws once, at a time when every animation is over.
struct DamTimeline<Content: View>: View {
    var motion: Bool
    var interval: Double = 1.0 / 30
    @ViewBuilder var content: (_ t: Double, _ date: Date) -> Content
    @State private var start = Date()
    @State private var visible = false
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.damCovered) private var covered

    var body: some View {
        TimelineView(.animation(minimumInterval: interval, paused: !motion || !visible || covered || scenePhase != .active)) { timeline in
            content(motion ? max(0, timeline.date.timeIntervalSince(start)) : stillTime, timeline.date)
        }
        .onAppear { visible = true }
        .onDisappear { visible = false }
    }
}

/// The time shown without motion: far past every entrance.
let stillTime: Double = 99

enum Haptics {
    @MainActor
    static func thud(heavy: Bool, enabled: Bool) {
        guard enabled else { return }
        UIImpactFeedbackGenerator(style: heavy ? .heavy : .light).impactOccurred()
    }
}
