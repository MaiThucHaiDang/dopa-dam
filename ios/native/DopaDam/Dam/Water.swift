import SwiftUI
import DopaDamCore

// Water: layered waves, bubbles, foam.

/// Height of the surface at `x`: two sines that never line up, so the water does not look like a pattern.
private func surface(_ x: Double, _ length: Double, _ t: Double, _ speed: Double) -> Double {
    let tau = 2 * Double.pi
    return 0.65 * sin(tau * (x / length + t * speed)) + 0.35 * sin(tau * (x / (length * 0.57) - t * speed * 0.7) + 1.3)
}

private func wavePoints(_ left: Double, _ right: Double, _ top: Double, amp: Double, length: Double, t: Double,
                        speed: Double, step: Double) -> [CGPoint] {
    var points: [CGPoint] = []
    var x = left
    while x < right {
        points.append(CGPoint(x: x, y: top + amp * surface(x, length, t, speed)))
        x += step
    }
    points.append(CGPoint(x: right, y: top + amp * surface(right, length, t, speed)))
    return points
}

private func body(_ points: [CGPoint], bottom: Double) -> Path {
    var path = Path()
    path.move(to: CGPoint(x: points[0].x, y: bottom))
    for p in points { path.addLine(to: p) }
    path.addLine(to: CGPoint(x: points[points.count - 1].x, y: bottom))
    path.closeSubpath()
    return path
}

/// A body of water between `left` and `right` whose surface is at `top`; `t` is the time in seconds.
func drawWater(_ context: GraphicsContext, left: Double, right: Double, top: Double, bottom: Double, t: Double, calm: Double = 1) {
    if bottom <= top || right <= left { return }
    let amp = 4 * calm
    let back = Theme.C.waterDeep.mix(Theme.C.accent, 0.35)
    let far = wavePoints(left, right, top - 3, amp: amp, length: 150, t: t, speed: 0.16, step: 6)
    context.fill(body(far, bottom: bottom), with: .color(back.alpha(0.55)))
    let near = wavePoints(left, right, top, amp: amp * 0.9, length: 110, t: t + 3, speed: -0.22, step: 6)
    let gradient = Gradient(stops: [
        .init(color: Theme.C.waterDeep.mix(Theme.C.accent, 0.72).color, location: 0),
        .init(color: Theme.C.waterDeep.mix(Theme.C.accent, 0.38).color, location: 0.18),
        .init(color: Theme.waterDeep, location: 1),
    ])
    context.fill(body(near, bottom: bottom),
                 with: .linearGradient(gradient, startPoint: CGPoint(x: left, y: top), endPoint: CGPoint(x: left, y: bottom)))
    // A bright line where the surface catches the moon.
    var crest = Path()
    crest.addLines(near)
    context.stroke(crest, with: .color(Theme.C.foam.alpha(0.75)), lineWidth: 1.6)
}

/// Bubbles rising between `top` and `bottom`; each one loops on its own period.
func drawBubbles(_ context: GraphicsContext, left: Double, right: Double, top: Double, bottom: Double, t: Double,
                 unit: Double = 1, count: Int, seed: Int = 3) {
    if bottom - top < 12 * unit { return }
    var random = DamRandom(seed)
    for _ in 0..<count {
        let x = mix(left, right, random.float())
        let period = 4 + random.float() * 5
        let phase = random.float()
        let r = (0.8 + random.float() * 1.8) * unit
        let f = (t / period + phase).truncatingRemainder(dividingBy: 1)
        let y = mix(bottom, top + 5 * unit, f)
        circle(context, x + sin(t * 1.4 + phase * 2 * .pi) * 3 * unit, y, r, Theme.C.foam.alpha(0.32 * max(0, sin(f * .pi))))
    }
}

/// Foam where falling water lands.
func drawFoam(_ context: GraphicsContext, x: Double, y: Double, spread: Double, t: Double, strength: Double = 1, seed: Int = 9) {
    var random = DamRandom(seed)
    for _ in 0..<16 {
        let phase = random.float()
        let f = (t * (0.8 + random.float() * 0.6) + phase).truncatingRemainder(dividingBy: 1)
        let dir = random.float() * 2 - 1
        let px = x + dir * spread * f
        let py = y - sin(f * .pi) * spread * 0.35 * random.float()
        circle(context, px, py, 1.2 + 2.6 * (1 - f), Theme.C.foam.alpha(0.7 * (1 - f) * strength))
    }
}

/// The whole view under water, after the dam has given way.
func drawFlood(_ context: GraphicsContext, size: CGSize, t: Double, rise: Double) {
    let w = Double(size.width)
    let h = Double(size.height)
    let top = mix(h + 20, -30, rise)
    context.fill(box(0, max(0, top), w, h - max(0, top)), with: .color(Color(hex: 0x05263A)))
    let foam = wavePoints(0, w, top - 14, amp: 12, length: 210, t: t, speed: 0.5, step: 8)
    context.fill(body(foam, bottom: h), with: .color(Theme.C.foam.alpha(0.5)))
    let water = wavePoints(0, w, top, amp: 13, length: 170, t: t, speed: -0.6, step: 8)
    context.fill(body(water, bottom: h), with: .linearGradient(
        Gradient(colors: [Theme.C.waterDeep.mix(Theme.C.accent, 0.6).color, Color(hex: 0x06283C)]),
        startPoint: CGPoint(x: 0, y: max(0, top)), endPoint: CGPoint(x: 0, y: h)))
    drawBubbles(context, left: 0, right: w, top: max(0, top), bottom: h, t: t * 2.2, unit: 1.8, count: 34)
}
