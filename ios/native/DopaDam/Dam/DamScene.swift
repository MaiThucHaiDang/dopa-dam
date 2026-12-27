import SwiftUI
import DopaDamCore

/// The picture on the first tab: the reservoir fills with the day's entertainment, the turbine makes "điện".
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

    private func ridge(_ context: GraphicsContext, width: Double, base: Double, height: Double, seed: Int, color: Color, foot: Double) {
        var random = DamRandom(seed)
        var path = Path()
        path.move(to: CGPoint(x: 0, y: foot))
        var x = 0.0
        path.addLine(to: CGPoint(x: 0, y: base))
        var up = true
        while x < width {
            let step = width * (0.08 + random.float() * 0.1)
            let y = up ? base - height * (0.5 + random.float() * 0.5) : base - height * random.float() * 0.35
            path.addQuadCurve(to: CGPoint(x: min(width, x + step), y: y),
                              control: CGPoint(x: x + step * 0.5, y: up ? y + height * 0.1 : y))
            x += step
            up.toggle()
        }
        path.addLine(to: CGPoint(x: width, y: foot))
        path.closeSubpath()
        context.fill(path, with: .color(color))
    }

    private func drawScene(_ context: GraphicsContext, size: CGSize, level: Double, t: Double, face: Image, faceSize: CGSize) {
        let w = Double(size.width)
        let h = Double(size.height)
        func vertical(_ gradient: Gradient, _ from: Double, _ to: Double) -> GraphicsContext.Shading {
            .linearGradient(gradient, startPoint: CGPoint(x: 0, y: from), endPoint: CGPoint(x: 0, y: to))
        }
        // Night sky.
        context.fill(box(0, 0, w, h), with: vertical(Gradient(stops: [
            .init(color: Color(hex: 0x06121C), location: 0), .init(color: Color(hex: 0x0D3346), location: 0.55),
            .init(color: Color(hex: 0x124457), location: 1),
        ]), 0, h))
        var random = DamRandom(4)
        for i in 0..<42 {
            let twinkle = 0.35 + 0.35 * sin(t * (0.6 + random.float()) + Double(i))
            let r = 0.5 + random.float() * 0.9
            let x = random.float() * w
            circle(context, x, random.float() * h * 0.42, r, Theme.C.foam.alpha(max(0, twinkle)))
        }
        let moon = CGPoint(x: w * 0.84, y: h * 0.2)
        context.fill(Path(ellipseIn: CGRect(x: moon.x - 62, y: moon.y - 62, width: 124, height: 124)), with: .radialGradient(
            Gradient(colors: [Theme.C.foam.alpha(0.28), Theme.C.foam.alpha(0)]), center: moon, startRadius: 0, endRadius: 62))
        circle(context, moon.x, moon.y, 17, Color(hex: 0xEAF7FB))
        circle(context, moon.x - 5, moon.y - 3, 3.4, Color(hex: 0xCFE3EA))
        circle(context, moon.x + 6, moon.y + 5, 2.2, Color(hex: 0xCFE3EA))
        ridge(context, width: w, base: h * 0.56, height: h * 0.24, seed: 31, color: Color(hex: 0x0E3040), foot: h)
        ridge(context, width: w, base: h * 0.66, height: h * 0.18, seed: 12, color: Color(hex: 0x0A2431), foot: h)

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
        drawWater(context, left: 0, right: up + 4, top: top, bottom: h, t: t)
        drawBubbles(context, left: 0, right: up, top: top, bottom: h, t: t, count: 16)
        // River below the dam.
        drawWater(context, left: up, right: w, top: river, bottom: h, t: t * 1.3, calm: 0.55)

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
            Gradient(colors: [RGB(0x050E14).alpha(0), RGB(0x050E14).alpha(0.7)]),
            startPoint: CGPoint(x: w * 0.5, y: 0), endPoint: CGPoint(x: toe, y: 0)))
        // Crest road and railing.
        context.fill(box(up - 5, crest - 5, crestEnd - up + 11, 7, radius: 2), with: .color(Theme.stoneLight))
        var rx = up - 2
        while rx < crestEnd + 4 {
            line(context, rx, crest - 5, rx, crest - 12, Theme.stoneLight, 1.3)
            rx += 6
        }
        line(context, up - 4, crest - 12, crestEnd + 5, crest - 12, Theme.stoneLight, 1.5)

        // Depth marks on the wet side: quarter, half, three quarters, full.
        for i in 1...4 {
            let y = mix(low, full, Double(i) / 4)
            let color = i == 4 ? Theme.C.danger : Theme.C.foam
            line(context, up - (i % 2 == 0 ? 12 : 8), y, up - 2, y, color.alpha(0.85), 1.7)
        }

        // Over the budget the lake runs over the crest.
        if level > 1 {
            let flow = part(level, 1, 1.08)
            var spill = Path()
            spill.move(to: CGPoint(x: up, y: crest - 6))
            spill.addLine(to: CGPoint(x: crestEnd + 2, y: crest - 6))
            spill.addCurve(to: CGPoint(x: toe + 4, y: river + 6), control1: CGPoint(x: w * 0.63, y: h * 0.6),
                           control2: CGPoint(x: w * 0.705, y: h * 0.82))
            context.stroke(spill, with: .color(Theme.C.accent.alpha(0.75 * flow)), style: StrokeStyle(lineWidth: 9, lineCap: .round))
            context.stroke(spill, with: .color(Theme.C.foam.alpha(0.8 * flow)),
                           style: StrokeStyle(lineWidth: 3, lineCap: .round, dash: [14, 9], dashPhase: -t * 90))
            drawFoam(context, x: toe + 8, y: river + 4, spread: 30, t: t, strength: flow)
        }

        // Powerhouse.
        let hx = w * 0.72
        let hy = h * 0.68
        let hw = w * 0.21
        let hh = river - hy + 4
        context.fill(box(hx, hy, hw, hh, radius: 4), with: .color(Color(hex: 0x1D333E)))
        context.fill(box(hx - 4, hy - 5, hw + 8, 8, radius: 3), with: .color(Color(hex: 0x31505E)))
        let lit = min(6, max(power > 0 ? 1 : 0, Int(power * 6)))
        let cell = hw * 0.14
        for i in 0..<6 {
            let x = hx + hw * 0.5 + Double(i % 3) * cell * 1.25
            let y = hy + 10 + Double(i / 3) * cell * 1.35
            let on = i < lit
            if on {
                let c = CGPoint(x: x + cell / 2, y: y + cell / 2)
                context.fill(Path(ellipseIn: CGRect(x: c.x - cell * 1.6, y: c.y - cell * 1.6, width: cell * 3.2, height: cell * 3.2)),
                             with: .radialGradient(Gradient(colors: [Theme.C.power.alpha(0.35), Theme.C.power.alpha(0)]),
                                                   center: c, startRadius: 0, endRadius: cell * 1.6))
            }
            context.fill(box(x, y, cell, cell, radius: 1.5), with: .color(on ? Theme.power : Color(hex: 0x10232C)))
        }
        let wheel = min(hh * 0.42, hw * 0.24)
        let speed = spinning ? 1.1 : 0.12 + 0.2 * power
        drawTurbine(context, center: CGPoint(x: hx + hw * 0.25, y: hy + hh * 0.52), radius: wheel, angle: t * 360 * speed, blades: 7)
        drawFoam(context, x: hx + hw * 0.25, y: river + 4, spread: 20, t: t * (spinning ? 1.6 : 0.7),
                 strength: spinning ? 1 : 0.55, seed: 14)

        // Power line.
        let px = w * 0.965
        let py = h * 0.5
        let steel = Color(hex: 0x6E8D9A)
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
        // A little mist over the water.
        let mist = Theme.C.bg.mix(Theme.C.waterDeep, 0.2)
        context.fill(box(0, h * 0.86, w, h * 0.14), with: vertical(Gradient(colors: [mist.alpha(0), mist.alpha(0.55)]), h * 0.86, h))
    }
}
