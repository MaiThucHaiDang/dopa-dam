import SwiftUI

/// The app's own icons on a 24 x 24 grid, one stroke weight, the same drawings as Icons.kt on Android.
enum DamIcon: String, CaseIterable {
    case dam, wall, turbine, chart, person, sliders, timer, key, archive, medal, info, calendar, bolt

    /// The lines of the icon.
    var strokes: Path {
        var p = Path()
        func line(_ x1: CGFloat, _ y1: CGFloat, _ x2: CGFloat, _ y2: CGFloat) {
            p.move(to: CGPoint(x: x1, y: y1))
            p.addLine(to: CGPoint(x: x2, y: y2))
        }
        func circle(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) {
            p.addEllipse(in: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r))
        }
        func poly(_ points: [(CGFloat, CGFloat)], close: Bool = false) {
            p.move(to: CGPoint(x: points[0].0, y: points[0].1))
            for q in points.dropFirst() { p.addLine(to: CGPoint(x: q.0, y: q.1)) }
            if close { p.closeSubpath() }
        }
        func wave(_ y: CGFloat) {
            p.move(to: CGPoint(x: 2.5, y: y))
            p.addQuadCurve(to: CGPoint(x: 7, y: y), control: CGPoint(x: 4.75, y: y - 2))
            p.addQuadCurve(to: CGPoint(x: 11.5, y: y), control: CGPoint(x: 9.25, y: y + 2))
        }
        switch self {
        case .dam:
            p.move(to: CGPoint(x: 12, y: 4))
            p.addLine(to: CGPoint(x: 15.5, y: 4))
            p.addCurve(to: CGPoint(x: 20.5, y: 20), control1: CGPoint(x: 15.8, y: 10), control2: CGPoint(x: 17.1, y: 15))
            p.addLine(to: CGPoint(x: 11.5, y: 20))
            p.closeSubpath()
            wave(10.5)
            wave(15.5)
            line(2.5, 20, 20.5, 20)
        case .wall:
            p.addRect(CGRect(x: 3.5, y: 5, width: 17, height: 14.5))
            line(3.5, 9.8, 20.5, 9.8)
            line(3.5, 14.6, 20.5, 14.6)
            for x in [9, 15.5] as [CGFloat] { line(x, 5, x, 9.8); line(x, 14.6, x, 19.5) }
            for x in [6.3, 12.2, 18.2] as [CGFloat] { line(x, 9.8, x, 14.6) }
        case .turbine:
            circle(12, 12, 9)
            circle(12, 12, 2.2)
            p.move(to: CGPoint(x: 12, y: 9.8))
            p.addCurve(to: CGPoint(x: 13, y: 4), control1: CGPoint(x: 10.5, y: 7.5), control2: CGPoint(x: 11, y: 5.5))
            p.move(to: CGPoint(x: 14, y: 11.5))
            p.addCurve(to: CGPoint(x: 19.5, y: 13.5), control1: CGPoint(x: 16.7, y: 10.7), control2: CGPoint(x: 18.5, y: 11.5))
            p.move(to: CGPoint(x: 10.3, y: 13.3))
            p.addCurve(to: CGPoint(x: 5.8, y: 17.1), control1: CGPoint(x: 9.8, y: 16), control2: CGPoint(x: 8.1, y: 17.3))
        case .chart:
            line(4, 20, 20, 20)
            line(6.5, 20, 6.5, 14)
            line(11.2, 20, 11.2, 9)
            line(16, 20, 16, 4.5)
        case .person:
            circle(12, 8, 4)
            p.move(to: CGPoint(x: 4.5, y: 20.5))
            p.addCurve(to: CGPoint(x: 12, y: 14.5), control1: CGPoint(x: 5.1, y: 16.5), control2: CGPoint(x: 8, y: 14.5))
            p.addCurve(to: CGPoint(x: 19.5, y: 20.5), control1: CGPoint(x: 16, y: 14.5), control2: CGPoint(x: 18.9, y: 16.5))
        case .sliders:
            line(5, 7, 13, 7); line(17, 7, 19, 7); line(5, 12, 7, 12); line(11, 12, 19, 12); line(5, 17, 11, 17); line(15, 17, 19, 17)
            circle(15, 7, 1.8); circle(9, 12, 1.8); circle(13, 17, 1.8)
        case .timer:
            circle(12, 13.5, 7.5)
            poly([(12, 9.5), (12, 13.5), (14.5, 15)])
            line(9.5, 3, 14.5, 3)
        case .key:
            circle(8, 15, 4)
            line(11, 12.2, 19.5, 4)
            line(16, 7.5, 18.8, 10.3)
        case .archive:
            p.addRect(CGRect(x: 4, y: 5, width: 16, height: 4))
            poly([(5.5, 9), (5.5, 19.5), (18.5, 19.5), (18.5, 9)])
            line(10, 13, 14, 13)
        case .medal:
            circle(12, 15.5, 5.5)
            poly([(8.8, 10.8), (6, 3.5), (10, 3.5), (12, 8), (14, 3.5), (18, 3.5), (15.2, 10.8)])
        case .info:
            circle(12, 12, 8.5)
            line(12, 11, 12, 16.5)
            line(12, 7.8, 12, 7.9)
        case .calendar:
            p.addRect(CGRect(x: 4, y: 6, width: 16, height: 14))
            line(4, 10.5, 20, 10.5); line(8.5, 3.5, 8.5, 7.5); line(15.5, 3.5, 15.5, 7.5)
        case .bolt:
            poly([(13.5, 2.5), (5.5, 13.5), (11, 13.5), (9.5, 21.5), (18, 10), (12, 10)], close: true)
        }
        return p
    }

    /// Icons that are filled rather than outlined.
    var filled: Bool { self == .bolt }
}

/// An icon drawn in the given colour.
struct DamIconView: View {
    let icon: DamIcon
    var size: CGFloat = 22
    var color: Color = Theme.accent

    var body: some View {
        let scale = size / 24
        let path = icon.strokes.applying(CGAffineTransform(scaleX: scale, y: scale))
        Group {
            if icon.filled {
                path.fill(color)
            } else {
                path.stroke(color, style: StrokeStyle(lineWidth: 1.8 * scale, lineCap: .round, lineJoin: .round))
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
