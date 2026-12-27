import SwiftUI

// The turbine wheel, alone or as the focus dial.

/// A wheel of `blades` curved blades around a hub; `angle` in degrees.
func drawTurbine(_ context: GraphicsContext, center: CGPoint, radius: Double, angle: Double, blades: Int = 9,
                 glow: RGB = Theme.C.accent) {
    let metal = Theme.C.stoneLight
    let disc = Path(ellipseIn: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
    context.fill(disc, with: .radialGradient(
        Gradient(colors: [Theme.C.waterDeep.mix(glow, 0.25).color, Theme.surface]), center: center, startRadius: 0, endRadius: radius))
    var blade = Path()
    func p(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: radius * x, y: radius * y) }
    blade.move(to: p(0, -0.2))
    blade.addCurve(to: p(0.12, -0.93), control1: p(0.34, -0.34), control2: p(0.4, -0.72))
    blade.addCurve(to: p(-0.1, -0.24), control1: p(0.2, -0.66), control2: p(0.1, -0.42))
    blade.closeSubpath()
    for i in 0..<blades {
        var c = context
        c.translateBy(x: center.x, y: center.y)
        c.rotate(by: .degrees(angle + Double(i) * 360 / Double(blades)))
        c.fill(blade, with: .linearGradient(Gradient(colors: [Theme.foam, metal.color, Theme.stoneDark]),
                                            startPoint: p(0, -1), endPoint: p(0.3, 0)))
    }
    circle(context, center.x, center.y, radius * 0.27, Theme.stoneDark)
    circle(context, center.x, center.y, radius * 0.2, metal.mix(Theme.C.foam, 0.3).color)
    circle(context, center.x, center.y, radius * 0.08, Theme.stoneDark)
    context.stroke(disc, with: .color(metal.alpha(0.6)), lineWidth: radius * 0.045)
}

/// The focus dial: progress runs around the wheel like water in the casing. `spin` turns per second. A change of
/// `progress` inside an animation moves from the old value to the new one.
struct TurbineDial: View, Animatable {
    var progress: Double
    var spin: Double
    var motion: Bool

    var animatableData: Double {
        get { progress }
        set { progress = newValue }
    }

    var body: some View {
        DamTimeline(motion: motion && spin > 0) { t, _ in
            Canvas { context, size in
                let r = Double(min(size.width, size.height)) / 2
                let center = CGPoint(x: size.width / 2, y: size.height / 2)
                let stroke = 13.0
                let inset = stroke / 2 + 3
                var track = Path()
                track.addArc(center: center, radius: r - inset, startAngle: .degrees(0), endAngle: .degrees(360), clockwise: false)
                context.stroke(track, with: .color(Theme.surfaceRaised), lineWidth: stroke)
                if progress > 0 {
                    let end = -90 + 360 * clamp01(progress)
                    var arc = Path()
                    arc.addArc(center: center, radius: r - inset, startAngle: .degrees(-90), endAngle: .degrees(end), clockwise: false)
                    let sweep = Gradient(stops: [
                        .init(color: Theme.C.waterDeep.mix(Theme.C.accent, 0.6).color, location: 0),
                        .init(color: Theme.accent, location: 0.75),
                        .init(color: Theme.foam, location: 1),
                    ])
                    context.stroke(arc, with: .conicGradient(sweep, center: center, angle: .degrees(-90)),
                                   style: StrokeStyle(lineWidth: stroke, lineCap: .round))
                    let a = end * .pi / 180
                    circle(context, center.x + cos(a) * (r - inset), center.y + sin(a) * (r - inset), stroke * 0.34, Theme.foam)
                }
                drawTurbine(context, center: center, radius: r - stroke - 14, angle: t * 360 * spin)
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}
