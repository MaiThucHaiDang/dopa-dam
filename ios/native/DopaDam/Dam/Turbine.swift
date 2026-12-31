import SwiftUI

// The turbine wheel, alone or as the focus dial.

/// A wheel of `blades` curved blades around a hub; `angle` in degrees.
func drawTurbine(_ context: GraphicsContext, center: CGPoint, radius: Double, angle: Double, blades: Int = 9) {
    let metal = Theme.C.stoneLight
    let disc = Path(ellipseIn: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
    context.fill(disc, with: .color(Color(hex: 0x0B211D)))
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
        c.fill(blade, with: .color(metal.color))
    }
    circle(context, center.x, center.y, radius * 0.27, Theme.stoneDark)
    circle(context, center.x, center.y, radius * 0.2, metal.mix(Theme.C.foam, 0.3).color)
    circle(context, center.x, center.y, radius * 0.08, Theme.stoneDark)
    context.stroke(disc, with: .color(metal.alpha(0.6)), lineWidth: radius * 0.045)
}

/// The focus dial: progress runs around the wheel, mark by mark. `spin` turns per second. A change of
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
                let stroke = 10.0
                // Sixty marks around the casing, as on a control room gauge.
                for i in 0..<60 {
                    let a = Double(i * 6 - 90) * .pi / 180
                    let done = Double(i) / 60 < clamp01(progress)
                    let strong = i % 5 == 0
                    var mark = Path()
                    mark.move(to: CGPoint(x: center.x + cos(a) * (r - stroke), y: center.y + sin(a) * (r - stroke)))
                    mark.addLine(to: CGPoint(x: center.x + cos(a) * r, y: center.y + sin(a) * r))
                    context.stroke(mark, with: .color(done ? Theme.accent : strong ? Theme.stone : Theme.border),
                                   lineWidth: strong ? 3.5 : 2)
                }
                drawTurbine(context, center: center, radius: r - stroke - 12, angle: t * 360 * spin)
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}
