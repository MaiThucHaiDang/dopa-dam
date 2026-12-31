import SwiftUI
import DopaDamCore

// Cut stones: one stone, the wall painted once into one image per course, and the cracks.

private let mortar = RGB(0x1C322B)

/// Paints one stone into a w x h box at (left, top).
func drawStone(_ context: GraphicsContext, _ stone: Stone, left: Double, top: Double, w: Double, h: Double) {
    let gap = min(w, h) * 0.035 + 1
    let x = left + gap
    let y = top + gap
    let sw = w - 2 * gap
    let sh = h - 2 * gap
    if sw <= 0 || sh <= 0 { return }
    let r = min(sw, sh) * 0.05
    let base = Theme.C.stoneDark.mix(Theme.C.stone, stone.tone)
    // Shadow edge, body, lit edge: enough to read as a cut block.
    context.fill(Path(roundedRect: CGRect(x: x, y: y + gap * 0.9, width: sw, height: sh), cornerRadius: r),
                 with: .color(Color(hex: 0x26352E)))
    let body = Gradient(colors: [base.mix(Theme.C.stoneLight, 0.28).color, base.color, base.mix(Theme.C.stoneDark, 0.55).color])
    context.fill(Path(roundedRect: CGRect(x: x, y: y, width: sw, height: sh), cornerRadius: r),
                 with: .linearGradient(body, startPoint: CGPoint(x: x, y: y), endPoint: CGPoint(x: x + sw * 0.7, y: y + sh)))
    line(context, x + r, y + 1, x + sw - r, y + 1, Theme.C.stoneLight.alpha(0.55), max(1.5, gap * 0.5))
    line(context, x + 1, y + r, x + 1, y + sh - r, Theme.C.stoneLight.alpha(0.25), max(1, gap * 0.4))
    // Chisel marks and pits, always the same for the same stone.
    var random = DamRandom(Int(stone.x * 9973 + stone.y * 7919 + stone.tone * 104_729))
    for _ in 0..<5 {
        let px = x + sw * (0.12 + random.float() * 0.76)
        let py = y + sh * (0.18 + random.float() * 0.64)
        let len = sw * (0.03 + random.float() * 0.07)
        let angle = -0.5 + random.float() * 0.4
        line(context, px, py, px + cos(angle) * len, py + sin(angle) * len, Color(hex: 0x26352E).opacity(0.35), max(1.2, gap * 0.4))
    }
    if stone.moss {
        let moss = RGB(0x4C6B45).alpha(0.35)
        for _ in 0..<6 {
            let px = x + sw * (0.06 + random.float() * 0.5)
            let radius = sh * (0.05 + random.float() * 0.07)
            circle(context, px, y + sh * (0.9 - random.float() * 0.1), radius, moss)
        }
    }
}

func line(_ context: GraphicsContext, _ x1: Double, _ y1: Double, _ x2: Double, _ y2: Double, _ color: Color, _ width: Double) {
    var p = Path()
    p.move(to: CGPoint(x: x1, y: y1))
    p.addLine(to: CGPoint(x: x2, y: y2))
    context.stroke(p, with: .color(color), style: StrokeStyle(lineWidth: width, lineCap: .round))
}

func circle(_ context: GraphicsContext, _ x: Double, _ y: Double, _ r: Double, _ color: Color) {
    context.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)), with: .color(color))
}

func box(_ x: Double, _ y: Double, _ w: Double, _ h: Double, radius: Double = 0) -> Path {
    let rect = CGRect(x: x, y: y, width: max(0, w), height: max(0, h))
    return radius > 0 ? Path(roundedRect: rect, cornerRadius: radius) : Path(rect)
}

/// The wall ready to draw: one image per course.
struct WallArt {
    struct Course {
        var top: Double
        var height: Double
        var image: Image
    }

    var size: CGSize
    var courses: [Course]
}

let wallCourses = 9

/// The last painted pictures: the same phone always needs the same wall.
@MainActor
enum ArtCache {
    private static var wallArt: WallArt?
    private static var faces: [String: Image] = [:]

    static func wall(_ size: CGSize, scale: CGFloat) -> WallArt {
        if let art = wallArt, art.size == size { return art }
        let width = Double(size.width)
        let height = Double(size.height)
        let stones = stoneLayout(courses: wallCourses, perCourse: 4)
        var courses: [WallArt.Course] = []
        for c in 0..<wallCourses {
            let row = stones.filter { $0.course == c }
            let h = row[0].h * height
            let imageHeight = h.rounded(.down) + 3
            let image = paint(CGSize(width: width, height: imageHeight), scale: scale) { context in
                context.fill(box(0, 0, width, imageHeight), with: .color(mortar.color))
                for s in row { drawStone(context, s, left: s.x * width, top: 0, w: s.w * width, h: h) }
            }
            courses.append(WallArt.Course(top: row[0].y * height, height: imageHeight, image: image))
        }
        let art = WallArt(size: size, courses: courses)
        wallArt = art
        return art
    }

    /// The stone face of the small dam in the scene.
    static func face(_ size: CGSize, scale: CGFloat) -> Image {
        let key = "\(Int(size.width))x\(Int(size.height))"
        if let image = faces[key] { return image }
        let image = paint(size, scale: scale) { context in
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Color(hex: 0x26352E)))
            for s in stoneLayout(courses: 11, perCourse: 5, seed: 21) {
                drawStone(context, s, left: s.x * size.width, top: s.y * size.height, w: s.w * size.width, h: s.h * size.height)
            }
        }
        faces[key] = image
        return image
    }

    private static func paint(_ size: CGSize, scale: CGFloat, _ draw: @escaping (GraphicsContext) -> Void) -> Image {
        let renderer = ImageRenderer(content: Canvas { context, _ in draw(context) }
            .frame(width: size.width, height: size.height))
        renderer.scale = scale
        return renderer.uiImage.map { Image(uiImage: $0) } ?? Image(systemName: "square.fill")
    }
}

/// Draws the part of the cracks that exists at damage `p` (0..1), over an area of `size`.
func drawCracks(_ context: GraphicsContext, _ cracks: [Crack], _ p: Double, size: CGSize) {
    if p <= 0 { return }
    let w = Double(size.width)
    let h = Double(size.height)
    for c in cracks {
        let grown = clamp01((p - c.from) / (c.to - c.from))
        if grown <= 0 { continue }
        var path = Path()
        let last = Double(c.points.count - 1) * grown
        path.move(to: CGPoint(x: c.points[0].x * w, y: c.points[0].y * h))
        for i in 1..<c.points.count {
            if Double(i - 1) >= last { break }
            let f = clamp01(last - Double(i - 1))
            let a = c.points[i - 1]
            let b = c.points[i]
            path.addLine(to: CGPoint(x: mix(a.x, b.x, f) * w, y: mix(a.y, b.y, f) * h))
        }
        let width = 3.2 * c.weight * (0.5 + 0.5 * grown)
        context.stroke(path, with: .color(RGB(0x0B211D).alpha(0.9)), style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round))
        // Water glints through the wide ones.
        if c.weight > 0.5 {
            context.stroke(path, with: .color(Theme.C.foam.alpha(0.55 * p)), style: StrokeStyle(lineWidth: width * 0.28, lineCap: .round, lineJoin: .round))
        }
    }
}
