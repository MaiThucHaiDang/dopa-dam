import SwiftUI
import DopaDamCore

// The dam giving way, and building itself again.

let burstSeconds = 2.1

/// Stones fly, water covers the screen, then it clears to whatever is below. Lets every touch through.
struct Burst: View {
    var title: String
    var haptics: Bool
    private let stones = flyingStones()
    private let cracks = crackPattern()

    var body: some View {
        DamTimeline(motion: true, interval: 1.0 / 60) { t, _ in
            let pop = part(t, 0.3, 0.62)
            let scale = pop < 1 ? 0.4 + 0.75 * easeOut(pop) : 1 + 0.15 * (1 - easeOut(part(t, 0.62, 0.8)))
            ZStack {
                Canvas { context, size in
                    let out = easeOut(part(t, burstSeconds - 0.42, burstSeconds))
                    draw(context, size: size, t: t, solid: 1 - out)
                }
                VStack(spacing: Theme.Space.sm) {
                    Text("VỠ ĐẬP!")
                        .font(Theme.fixedFont(56))
                        .foregroundColor(Theme.text)
                    Text(title)
                        .font(Theme.fixedFont(18, .semibold))
                        .foregroundColor(Theme.foam)
                        .multilineTextAlignment(.center)
                }
                .padding(Theme.Space.lg)
                .shadow(color: Theme.slab, radius: 12)
                .scaleEffect(scale)
                .rotationEffect(.degrees(-4))
                .opacity(pop * (1 - part(t, burstSeconds - 0.42, burstSeconds - 0.15)))
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .task {
            for _ in 0..<4 {
                Haptics.thud(heavy: true, enabled: haptics)
                try? await Task.sleep(for: .milliseconds(110))
            }
        }
    }

    private func draw(_ context: GraphicsContext, size: CGSize, t: Double, solid: Double) {
        if solid <= 0 { return }
        let w = Double(size.width)
        let h = Double(size.height)
        var base = context
        base.opacity = solid
        base.fill(box(0, 0, w, h), with: .color(Color(hex: 0x05263A)))
        // Clearing: only the dark water is left, fading out.
        if solid < 1 { return }
        let rush = easeOut(part(t, 0.06, 0.7))
        drawFlood(context, size: size, t: t, rise: rush)
        // White water where the breach is.
        let cx = w / 2
        let cy = h * 0.45
        if rush < 1 {
            for i in 0..<5 {
                circle(context, cx, cy, (0.12 + 0.2 * Double(i)) * h * (0.3 + rush), Theme.C.foam.alpha(0.32 * (1 - rush)))
            }
        }
        let shown = part(t, 0, 1.5)
        for f in stones {
            let s = f.stone
            let x = (s.x + f.vx * t) * w
            let y = (s.y + f.vy * t + 1.35 * t * t) * h
            let sw = s.w * w
            let sh = s.h * h
            if y > h + sh || x > w + sw || x < -2 * sw { continue }
            var c = context
            c.translateBy(x: x + sw / 2, y: y + sh / 2)
            c.rotate(by: .radians(f.spin * t))
            c.fill(box(-sw / 2 + 1, -sh / 2 + 1, sw - 2, sh - 2, radius: 5),
                   with: .color(Theme.C.stoneDark.mix(Theme.C.stoneLight, s.tone * 0.8).alpha(1 - 0.4 * shown)))
            line(c, -sw / 2 + 5, -sh / 2 + 2, sw / 2 - 5, -sh / 2 + 2, Theme.C.stoneLight.alpha(0.6), 1.6)
        }
        if t < 0.12 { drawCracks(context, cracks, 1, size: size) }
        // Spray.
        for i in 0..<46 {
            let a = Double(i) * 2.399
            let v = 0.5 + Double(i * 37 % 60) / 60
            let d = v * t
            let px = cx + cos(a) * d * w * 1.1
            let py = cy + sin(a) * d * h * 0.6 + 0.9 * t * t * h
            circle(context, px, py, 1.5 + Double(i % 4), Theme.C.foam.alpha(0.8 * (1 - shown)))
        }
        if t < 0.18 {
            var flash = context
            flash.opacity = 0.7 * max(0, sin(t / 0.18 * .pi))
            flash.fill(box(0, 0, w, h), with: .color(Theme.foam))
        }
    }
}

/// The stones come back and stack up again; the guard lands on top.
struct RebuildingDam: View {
    var motion: Bool
    /// Seconds to wait for the burst above to clear.
    var delay: Double
    private let stones = flyingStones(seed: 8)

    var body: some View {
        DamTimeline(motion: motion) { elapsed, _ in
            Canvas { context, size in
                draw(context, size: size, t: max(0, elapsed - delay))
            }
        }
        .accessibilityHidden(true)
    }

    private func draw(_ context: GraphicsContext, size: CGSize, t: Double) {
        let fullWidth = Double(size.width)
        let fullHeight = Double(size.height)
        context.fill(box(0, 0, fullWidth, fullHeight), with: .linearGradient(
            Gradient(colors: [Color(hex: 0x06121C), Color(hex: 0x0F3A4E), Theme.bg]),
            startPoint: .zero, endPoint: CGPoint(x: 0, y: fullHeight)))
        let top = fullHeight * 0.38
        let h = fullHeight * 0.54
        let w = fullWidth * 0.74
        let left = (fullWidth - w) / 2
        drawWater(context, left: 0, right: fullWidth, top: fullHeight * mix(0.3, 0.66, easeOut(part(t, 0, 1.6))), bottom: fullHeight, t: t)
        for (i, f) in stones.enumerated() {
            let s = f.stone
            // The bottom course first.
            let start = 0.35 + Double(8 - s.course) * 0.16 + Double(i % 5) * 0.03
            let p = easeOut(part(t, start, start + 0.45))
            if p <= 0 { continue }
            let away = 1 - p
            let x = left + s.x * w + f.vx * away * fullWidth * 0.8
            let y = top + s.y * h - away * fullHeight * 0.7
            var c = context
            c.translateBy(x: x + s.w * w / 2, y: y + s.h * h / 2)
            c.rotate(by: .radians(f.spin * 40 * away * .pi / 180))
            drawStone(c, s, left: -s.w * w / 2, top: -s.h * h / 2, w: s.w * w, h: s.h * h)
        }
        drawWater(context, left: 0, right: fullWidth, top: top + h - 8, bottom: fullHeight, t: t + 2)
        let land = easeOut(part(t, 2.1, 2.5))
        if land > 0 {
            let b = fullHeight * 0.25
            drawBeaver(context, .stern, t: t, box: CGRect(x: fullWidth / 2 - b / 2, y: top - b * 0.96 - (1 - land) * 60, width: b, height: b))
        }
    }
}
