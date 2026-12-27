import SwiftUI

// Hải Ly, the dam's guard: strict, a little funny, never insulting.

enum Mood { case stern, happy, panic, sleepy }

private let fur = Color(hex: 0x8B5E40)
private let furDark = Color(hex: 0x5F3E2A)
private let furLight = Color(hex: 0xD9B48C)
private let ink = Color(hex: 0x1A1310)

struct Beaver: View {
    var mood: Mood
    var motion = true

    var body: some View {
        DamTimeline(motion: motion) { t, _ in
            Canvas { context, size in
                drawBeaver(context, mood, t: t, box: CGRect(origin: .zero, size: size))
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

/// Drawn on a 100 x 100 grid inside `box`.
func drawBeaver(_ context: GraphicsContext, _ mood: Mood, t: Double, box: CGRect) {
    let u = Double(box.width) / 100
    let shake = mood == .panic ? sin(t * 34) * 0.8 : 0
    let breath = sin(t * (mood == .panic ? 9 : 2)) * 0.7
    func p(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: box.minX + (x + shake) * u, y: box.minY + y * u) }
    func rect(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> CGRect {
        CGRect(origin: p(x, y), size: CGSize(width: w * u, height: h * u))
    }
    func round(_ color: Color, _ x: Double, _ y: Double, _ w: Double, _ h: Double, _ r: Double, on: GraphicsContext) {
        on.fill(Path(roundedRect: rect(x, y, w, h), cornerRadius: r * u), with: .color(color))
    }
    func oval(_ color: Color, _ cx: Double, _ cy: Double, _ rx: Double, _ ry: Double) {
        context.fill(Path(ellipseIn: rect(cx - rx, cy - ry, rx * 2, ry * 2)), with: .color(color))
    }
    func stroke(_ color: Color, _ x1: Double, _ y1: Double, _ x2: Double, _ y2: Double, _ w: Double, on: GraphicsContext) {
        var path = Path()
        path.move(to: p(x1, y1))
        path.addLine(to: p(x2, y2))
        on.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: w * u, lineCap: .round))
    }
    func arc(_ r: CGRect, _ start: Double, _ sweep: Double, center: Bool) -> Path {
        var path = Path()
        if center { path.move(to: .zero) }
        path.addArc(center: .zero, radius: 1, startAngle: .degrees(start), endAngle: .degrees(start + sweep), clockwise: false)
        if center { path.closeSubpath() }
        return path.applying(CGAffineTransform(translationX: r.midX, y: r.midY).scaledBy(x: r.width / 2, y: r.height / 2))
    }
    func poly(_ points: [(Double, Double)]) -> Path {
        var path = Path()
        path.addLines(points.map { p($0.0, $0.1) })
        path.closeSubpath()
        return path
    }

    // Tail: a flat paddle that slaps the ground when he is strict.
    let slap: Double
    switch mood {
    case .stern: slap = -22 + 10 * abs(sin(t * 2.4))
    case .happy: slap = -20 + 12 * sin(t * 7)
    case .panic: slap = -30 + 16 * sin(t * 20)
    case .sleepy: slap = -12
    }
    var tail = context
    let pivot = p(70, 86)
    tail.translateBy(x: pivot.x, y: pivot.y)
    tail.rotate(by: .degrees(slap))
    tail.translateBy(x: -pivot.x, y: -pivot.y)
    round(furDark, 68, 78, 27, 15, 7, on: tail)
    for i in 0...3 {
        stroke(fur.opacity(0.6), 73 + Double(i) * 6, 80, 76 + Double(i) * 6, 91, 0.9, on: tail)
    }
    // Feet and body.
    oval(furDark, 38, 95, 11, 4.5)
    oval(furDark, 62, 95, 11, 4.5)
    oval(fur, 50, 73 + breath * 0.4, 26, 23)
    oval(furLight, 50, 77 + breath * 0.4, 17, 17)
    // Safety vest.
    context.fill(poly([(27, 62), (41, 57), (40, 92), (27, 86)]), with: .color(Color(hex: 0xFF8A3D)))
    context.fill(poly([(73, 62), (59, 57), (60, 92), (73, 86)]), with: .color(Color(hex: 0xFF8A3D)))
    stroke(Color(hex: 0xF7F3C6), 28, 76, 40, 78, 2.6, on: context)
    stroke(Color(hex: 0xF7F3C6), 72, 76, 60, 78, 2.6, on: context)

    // Head.
    let hy = breath
    oval(furDark, 29, 27 + hy, 6.5, 6.5)
    oval(furDark, 71, 27 + hy, 6.5, 6.5)
    oval(furLight, 29, 27.5 + hy, 3.4, 3.4)
    oval(furLight, 71, 27.5 + hy, 3.4, 3.4)
    oval(fur, 50, 40 + hy, 25, 21)
    // Helmet.
    context.fill(arc(rect(28, 9 + hy, 44, 34), 180, 180, center: true), with: .color(Theme.power))
    round(Color(hex: 0xE7A93A), 24, 24.5 + hy, 52, 4.6, 2.3, on: context)
    round(Color(hex: 0xFFE0A0), 47, 9.5 + hy, 6, 15, 3, on: context)

    // Eyes.
    let ey = 38 + hy
    switch mood {
    case .stern:
        for x in [40.0, 60.0] {
            oval(.white, x, ey, 4.6, 4.2)
            oval(ink, x + (50 - x) * 0.1, ey + 0.6, 2.3, 2.5)
        }
        stroke(furDark, 33.5, 31.5 + hy, 45.5, 35.5 + hy, 3.2, on: context)
        stroke(furDark, 66.5, 31.5 + hy, 54.5, 35.5 + hy, 3.2, on: context)
    case .happy:
        for x in [40.0, 60.0] {
            context.stroke(arc(rect(x - 4.5, ey - 3, 9, 8), 195, 150, center: false), with: .color(ink),
                           style: StrokeStyle(lineWidth: 2.2 * u, lineCap: .round))
        }
    case .panic:
        for x in [40.0, 60.0] {
            oval(.white, x, ey - 0.5, 6.4, 6.8)
            oval(ink, x + sin(t * 11), ey, 1.9, 1.9)
        }
    case .sleepy:
        for x in [40.0, 60.0] { stroke(ink, x - 4, ey + 1, x + 4, ey + 1.6, 2, on: context) }
    }
    // Muzzle, nose, the famous teeth.
    oval(furLight, 50, 49 + hy, 13.5, 8.5)
    let open = mood == .panic ? 3.5 : 0
    if mood == .panic { oval(ink, 50, 55.5 + hy, 5.5, 4.5) }
    let tooth = Color(hex: 0xFFFBEF)
    round(tooth, 45.4, 52 + hy + open * 0.3, 4.4, 7.2, 1.2, on: context)
    round(tooth, 50.2, 52 + hy + open * 0.3, 4.4, 7.2, 1.2, on: context)
    oval(ink, 50, 45 + hy, 4.4, 3)
    if mood == .happy {
        context.stroke(arc(rect(41, 44 + hy, 18, 9.5), 20, 140, center: false), with: .color(ink),
                       style: StrokeStyle(lineWidth: 1.4 * u, lineCap: .round))
    } else if mood != .panic {
        stroke(ink, 43, 53.4 + hy, 57, 53.4 + hy, 1.4, on: context)
    }

    // Arms.
    switch mood {
    case .stern:
        stroke(furDark, 28, 68, 58, 75, 8, on: context)
        stroke(fur, 72, 68, 42, 76, 8, on: context)
    case .happy:
        stroke(fur, 28, 67, 17, 53 + sin(t * 7) * 2, 7.5, on: context)
        stroke(fur, 72, 67, 83, 53 - sin(t * 7) * 2, 7.5, on: context)
    case .panic:
        stroke(fur, 28, 66, 24, 47, 7.5, on: context)
        stroke(fur, 72, 66, 76, 47, 7.5, on: context)
    case .sleepy:
        stroke(fur, 28, 68, 38, 82, 7.5, on: context)
        stroke(fur, 72, 68, 62, 82, 7.5, on: context)
    }
}
