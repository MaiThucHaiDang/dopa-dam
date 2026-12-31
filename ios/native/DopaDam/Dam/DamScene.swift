import SwiftUI
import DopaDamCore

/// The picture on the first tab: a reservoir among karst hills. It fills with the day's entertainment, jade while
/// within the budget and red with silt over it; the turbine makes "điện".
/// `level` is used / budget (1 = full, more = over the crest); `power` 0..1 lights the powerhouse; `spinning`
/// turns the wheel fast (a study session is running).
struct DamScene: View {
    var level: Double
    var power: Double
    var spinning: Bool
    var mood: Mood
    var motion: Bool
    /// The lake fills from empty when the scene first appears, and later moves from the old level to the new one.
    @State private var shown: Double = 0

    private var target: Double { min(1.15, max(0, level)) }

    var body: some View {
        DamCanvas(level: motion ? shown : target, power: power, spinning: spinning, mood: mood, motion: motion)
            .onAppear {
                withAnimation(motion ? .smooth(duration: 1.1) : nil) { shown = target }
            }
            .onChange(of: level) { _, _ in
                withAnimation(motion ? .damLevel : nil) { shown = target }
            }
            .accessibilityHidden(true)
    }
}

private struct DamCanvas: View, Animatable {
    var level: Double
    var power: Double
    var spinning: Bool
    var mood: Mood
    var motion: Bool
    @Environment(\.displayScale) private var displayScale

    var animatableData: Double {
        get { level }
        set { level = newValue }
    }

    var body: some View {
        GeometryReader { geometry in
            let size = geometry.size
            let faceSize = CGSize(width: max(1, (size.width * 0.33 + 6).rounded()), height: max(1, (size.height * 0.64).rounded()))
            let face = ArtCache.face(faceSize, scale: displayScale)
            DamTimeline(motion: motion) { t, _ in
                Canvas { context, size in
                    drawScene(context, size: size, level: level, t: t, face: face, faceSize: faceSize)
                }
            }
        }
    }

    /// A line of karst hills: steep, rounded, uneven.
    private func hills(_ context: GraphicsContext, size: CGSize, base: Double, rise: Double, step: Double, seed: Int, color: Color) {
        let width = Double(size.width)
        let height = Double(size.height)
        var random = DamRandom(seed)
        var path = Path()
        path.move(to: CGPoint(x: -step, y: height))
        path.addLine(to: CGPoint(x: -step, y: base))
        var x = -step
        while x < width + step {
            let wide = step * (0.55 + random.float() * 0.8)
            let top = base - rise * (0.35 + random.float() * 0.65)
            let end = base - rise * 0.12 * random.float()
            path.addCurve(to: CGPoint(x: x + wide * 0.5, y: top), control1: CGPoint(x: x + wide * 0.16, y: top + rise * 0.12),
                          control2: CGPoint(x: x + wide * 0.3, y: top))
            path.addCurve(to: CGPoint(x: x + wide, y: end), control1: CGPoint(x: x + wide * 0.74, y: top),
                          control2: CGPoint(x: x + wide * 0.8, y: base - rise * 0.2))
            x += wide
        }
        path.addLine(to: CGPoint(x: width + step * 2, y: height))
        path.closeSubpath()
        context.fill(path, with: .color(color))
    }

    private func drawScene(_ context: GraphicsContext, size: CGSize, level: Double, t: Double, face: Image, faceSize: CGSize) {
        let w = Double(size.width)
        let h = Double(size.height)
        func vertical(_ gradient: Gradient, _ from: Double, _ to: Double) -> GraphicsContext.Shading {
            .linearGradient(gradient, startPoint: CGPoint(x: 0, y: from), endPoint: CGPoint(x: 0, y: to))
        }
        // Morning in the valley.
        let haze = Theme.C.waterDeep.mix(Theme.C.foam, 0.16).color
        context.fill(box(0, 0, w, h), with: vertical(Gradient(stops: [
            .init(color: Theme.bg, location: 0), .init(color: haze, location: 0.62), .init(color: haze, location: 1),
        ]), 0, h))
        func mist(_ from: Double, _ to: Double, _ strength: Double) {
            context.fill(box(0, from, w, to - from), with: vertical(Gradient(stops: [
                .init(color: Theme.C.foam.alpha(0), location: 0), .init(color: Theme.C.foam.alpha(strength), location: 0.7),
                .init(color: Theme.C.foam.alpha(0), location: 1),
            ]), from, to))
        }
        let step = min(170, max(80, w * 0.3))
        hills(context, size: size, base: h * 0.6, rise: h * 0.27, step: step, seed: 12, color: Theme.C.waterDeep.mix(Theme.C.foam, 0.07).color)
        mist(h * 0.36, h * 0.66, 0.2)
        hills(context, size: size, base: h * 0.72, rise: h * 0.24, step: step * 1.25, seed: 31, color: Theme.C.bg.mix(Theme.C.waterDeep, 0.62).color)
        mist(h * 0.52, h * 0.78, 0.12)
        hills(context, size: size, base: h * 0.86, rise: h * 0.18, step: step * 1.5, seed: 8, color: Theme.C.bg.mix(Theme.C.waterDeep, 0.22).color)
        let red = part(level, 0.92, 1.02)

        let crest = h * 0.36
        let foot = h * 0.98
        let up = w * 0.49 // the wet side
        let crestEnd = w * 0.59
        let toe = w * 0.82
        let river = h * 0.86

        // Reservoir.
        let full = crest + 9
        let low = h * 0.83
        let top = level <= 1 ? mix(low, full, level) : mix(full, crest - 3, part(level, 1, 1.06))
        drawWater(context, left: 0, right: up + 4, top: top, bottom: h, t: t, red: red)
        drawBubbles(context, left: 0, right: up, top: top, bottom: h, t: t, count: 16)
        // River below the dam.
        drawWater(context, left: up, right: w, top: river, bottom: h, t: t * 1.3, calm: 0.55, red: red)

        // The dam.
        var shape = Path()
        shape.move(to: CGPoint(x: up, y: crest))
        shape.addLine(to: CGPoint(x: crestEnd, y: crest))
        shape.addCurve(to: CGPoint(x: toe, y: foot), control1: CGPoint(x: w * 0.615, y: h * 0.62),
                       control2: CGPoint(x: w * 0.69, y: h * 0.84))
        shape.addLine(to: CGPoint(x: toe, y: h))
        shape.addLine(to: CGPoint(x: up - 6, y: h))
        shape.closeSubpath()
        var clipped = context
        clipped.clip(to: shape)
        clipped.draw(face, in: CGRect(x: up - 6, y: crest, width: faceSize.width, height: faceSize.height))
        // The far side falls into shadow.
        clipped.fill(box(up, crest, toe - up + 6, h - crest), with: .linearGradient(
            Gradient(colors: [Theme.C.bg.alpha(0), Theme.C.bg.alpha(0.5)]),
            startPoint: CGPoint(x: w * 0.5, y: 0), endPoint: CGPoint(x: toe, y: 0)))
        // Crest road and railing.
        context.fill(box(up - 5, crest - 5, crestEnd - up + 11, 7, radius: 2), with: .color(Theme.stoneLight))
        var rx = up - 2
        while rx < crestEnd + 4 {
            line(context, rx, crest - 5, rx, crest - 12, Theme.stoneLight, 1.3)
            rx += 6
        }
        line(context, up - 4, crest - 12, crestEnd + 5, crest - 12, Theme.stoneLight, 1.5)

        // The staff gauge: a painted board in the water, red in the last quarter.
        let board = 11.0
        let bx = up - 24
        context.fill(box(bx, full - 4, board, h - full), with: .color(Theme.text))
        for i in 0..<20 {
            let mark = i % 5 == 0 ? board : board * 0.55
            context.fill(box(bx + board - mark, mix(full, low, Double(i) / 20), mark, (low - full) / 40),
                         with: .color(i < 5 ? Theme.silt : Theme.bg))
        }
        // Seen through the water below the surface.
        if h > top + 4 {
            context.fill(box(bx - 1, top + 4, board + 2, h - top - 4), with: .color(Theme.C.waterDeep.mix(Theme.C.silt, red).alpha(0.72)))
        }

        // Over the budget the lake runs over the crest.
        if level > 1 {
            let flow = part(level, 1, 1.08)
            var spill = Path()
            spill.move(to: CGPoint(x: up, y: crest - 6))
            spill.addLine(to: CGPoint(x: crestEnd + 2, y: crest - 6))
            spill.addCurve(to: CGPoint(x: toe + 4, y: river + 6), control1: CGPoint(x: w * 0.63, y: h * 0.6),
                           control2: CGPoint(x: w * 0.705, y: h * 0.82))
            context.stroke(spill, with: .color(Theme.C.accent.mix(Theme.C.siltLight, red).alpha(0.9 * flow)), style: StrokeStyle(lineWidth: 9, lineCap: .round))
            context.stroke(spill, with: .color(Theme.C.foam.alpha(0.8 * flow)),
                           style: StrokeStyle(lineWidth: 3, lineCap: .round, dash: [14, 9], dashPhase: -t * 90))
            drawFoam(context, x: toe + 8, y: river + 4, spread: 30, t: t, strength: flow)
        }

        // Powerhouse.
        let hx = w * 0.72
        let hy = h * 0.68
        let hw = w * 0.21
        let hh = river - hy + 4
        context.fill(box(hx, hy, hw, hh), with: .color(Theme.stoneDark))
        context.fill(box(hx, hy, hw * 0.46, hh), with: .color(Theme.C.stoneDark.mix(Theme.C.bg, 0.45).color))
        context.fill(box(hx - 4, hy - 5, hw + 8, 7), with: .color(Theme.C.stoneLight.mix(Theme.C.foam, 0.2).color))
        let lit = min(6, max(power > 0 ? 1 : 0, Int(power * 6)))
        let cell = hw * 0.14
        for i in 0..<6 {
            let x = hx + hw * 0.5 + Double(i % 3) * cell * 1.25
            let y = hy + 10 + Double(i / 3) * cell * 1.35
            let on = i < lit
            context.fill(box(x, y, cell, cell), with: .color(on ? Theme.power : Theme.C.bg.mix(Theme.C.waterDeep, 0.5).color))
        }
        let wheel = min(hh * 0.42, hw * 0.24)
        let speed = spinning ? 1.1 : 0.12 + 0.2 * power
        drawTurbine(context, center: CGPoint(x: hx + hw * 0.25, y: hy + hh * 0.52), radius: wheel, angle: t * 360 * speed, blades: 7)
        drawFoam(context, x: hx + hw * 0.25, y: river + 4, spread: 20, t: t * (spinning ? 1.6 : 0.7),
                 strength: spinning ? 1 : 0.55, seed: 14)

        // Power line.
        let px = w * 0.965
        let py = h * 0.5
        let steel = Theme.stoneLight
        line(context, px - 7, river, px, py, steel, 1.4)
        line(context, px + 7, river, px, py, steel, 1.4)
        line(context, px - 10, py + 12, px + 10, py + 12, steel, 1.4)
        var wire = Path()
        wire.move(to: CGPoint(x: hx + hw, y: hy))
        wire.addQuadCurve(to: CGPoint(x: px - 10, y: py + 12), control: CGPoint(x: hx + hw + 4, y: hy - 2))
        context.stroke(wire, with: .color(steel), lineWidth: 1.1)
        if lit > 0 {
            let f = (t * (0.35 + 0.5 * power)).truncatingRemainder(dividingBy: 1)
            circle(context, mix(hx + hw, px - 10, f), mix(hy, py + 12, f), 2.4, Theme.C.power.alpha(max(0, sin(f * .pi))))
        }

        // The guard stands on the crest.
        let b = 58.0
        drawBeaver(context, mood, t: t, box: CGRect(x: (up + crestEnd) / 2 - b / 2, y: crest - 8 - b * 0.96, width: b, height: b))
    }
}
