import SwiftUI
import DopaDamCore

/// How the wall leaves: up (Thoát) or aside, with water rushing through (Vào).
enum Opening: Equatable { case lift, gate }

let openingSeconds = 0.52
private let courseGap = 0.06
private let courseFall = 0.23
/// Where the wall begins, as a fraction of the height: above it are the lake and the guard.
let wallCrest = 0.2

/// The wall that drops in front of an app. Full screen and opaque from the first frame; `opening` starts the way
/// out, during which it becomes transparent. The lake moves slowly until `breathUntil`, then settles.
struct WallStage: View {
    var opening: Opening?
    var openedAt: Date?
    var breathUntil: Date
    var motion: Bool
    var haptics: Bool
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        GeometryReader { geometry in
            let size = geometry.size
            let art = ArtCache.wall(CGSize(width: size.width.rounded(), height: (size.height * (1 - wallCrest)).rounded()),
                                    scale: displayScale)
            DamTimeline(motion: motion, interval: 1.0 / 60) { t, date in
                Canvas { context, size in
                    let open: Double
                    if opening == nil {
                        open = 0
                    } else if !motion {
                        open = 1
                    } else {
                        open = clamp01(date.timeIntervalSince(openedAt ?? date) / openingSeconds)
                    }
                    draw(context, size: size, art: art, t: t, breath: clamp01(breathUntil.timeIntervalSince(date)), fall: motion ? t : stillTime, open: open)
                }
            }
        }
        .ignoresSafeArea()
        .task {
            guard motion else { return }
            try? await Task.sleep(for: .seconds(courseFall))
            for k in 0..<wallCourses {
                if Task.isCancelled { return }
                Haptics.thud(heavy: k == wallCourses - 1, enabled: haptics)
                try? await Task.sleep(for: .seconds(courseGap))
            }
        }
        .accessibilityHidden(true)
    }

    private func draw(_ context: GraphicsContext, size: CGSize, art: WallArt, t: Double, breath: Double, fall: Double, open: Double) {
        let w = Double(size.width)
        let h = Double(size.height)
        let crest = h * wallCrest
        let solid = 1 - part(open, 0.15, 0.9)
        if solid <= 0 { return }

        // The lake behind the wall. It rises and falls with the breath.
        var lake = context
        lake.opacity = solid
        lake.fill(box(0, 0, w, h), with: .linearGradient(Gradient(stops: [
            .init(color: Color(hex: 0x06121C), location: 0), .init(color: Color(hex: 0x0D3346), location: wallCrest),
            .init(color: Color(hex: 0x08202C), location: 1),
        ]), startPoint: .zero, endPoint: CGPoint(x: 0, y: h)))
        if opening == nil || open < 0.5 {
            let swell = sin(t * .pi / 4 - .pi / 2) * 9 * breath
            drawWater(context, left: 0, right: w, top: crest - 26 - swell, bottom: h, t: t)
        }
        if opening == .gate {
            var flood = context
            flood.opacity = solid
            drawFlood(flood, size: size, t: t, rise: part(open, 0, 0.35))
        }

        var shake = 0.0
        for k in 0..<wallCourses {
            let since = fall - (Double(k) * courseGap + courseFall)
            if since >= 0 && since <= 0.2 { shake += sin(since * 95) * (1 - since / 0.2) * 3 }
        }
        let lift = opening == .lift ? -easeIn(open) * (h + 40) : 0
        let aside = opening == .gate ? easeIn(open) * w * 0.62 : 0

        func wall(_ c: GraphicsContext) {
            for (index, course) in art.courses.enumerated() {
                let k = wallCourses - 1 - index // the bottom course lands first
                let start = Double(k) * courseGap
                let p = part(fall, start, start + courseFall)
                if p <= 0 { continue }
                let since = fall - start - courseFall
                let bounce = since >= 0 && since <= 0.16 ? -sin(since / 0.16 * .pi) * 6 : 0
                let drop = -(crest + course.top + course.height) * (1 - easeIn(p))
                c.draw(course.image, in: CGRect(x: 0, y: crest + course.top + drop + bounce, width: w, height: course.height))
            }
        }

        var moved = context
        moved.translateBy(x: shake * 0.4, y: shake + lift)
        if aside > 0 {
            let mid = w / 2
            var left = moved
            left.translateBy(x: -aside, y: 0)
            left.clip(to: box(0, 0, mid, h))
            wall(left)
            var right = moved
            right.translateBy(x: aside, y: 0)
            right.clip(to: box(mid, 0, w - mid, h))
            wall(right)
        } else {
            wall(moved)
        }
        // The coping and the guard on it, once the last course is down.
        let landed = Double(wallCourses - 1) * courseGap + courseFall
        let topDown = part(fall, landed, landed + 0.22)
        if topDown > 0 && aside == 0 {
            var coping = moved
            coping.opacity = topDown
            coping.fill(box(0, crest - 7, w, 9), with: .color(Theme.stoneLight))
            coping.fill(box(0, crest + 2, w, 2.5), with: .color(Theme.stoneDark))
            let b = min(crest * 0.62, 104)
            let hop = (1 - easeOut(topDown)) * -30
            drawBeaver(moved, .stern, t: t, box: CGRect(x: w - b - 22, y: crest - 7 - b * 0.965 + hop, width: b, height: b))
        }

        // Dust where a course hits, or drips from the rising wall.
        if opening == nil {
            var random = DamRandom(17)
            for (index, course) in art.courses.enumerated() {
                let since = fall - (Double(wallCourses - 1 - index) * courseGap + courseFall)
                for _ in 0..<9 {
                    let x = random.float() * w
                    let r = 6 + random.float() * 16
                    let dy = random.float() * 16
                    if since >= 0 && since <= 0.5 {
                        let f = since / 0.5
                        circle(context, x, crest + course.top + course.height - dy * f, r * (0.5 + f), Theme.C.stoneLight.alpha(0.2 * (1 - f)))
                    }
                }
            }
        } else if opening == .lift {
            var random = DamRandom(23)
            for _ in 0..<22 {
                let x = random.float() * w
                let from = random.float() * 0.4
                let f = part(open, from, from + 0.6)
                if f > 0 { circle(context, x, h + lift + f * 160, 2.2, Theme.C.accent.alpha(0.7 * (1 - f))) }
            }
        }
    }
}
