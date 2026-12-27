import Foundation

// The geometry of the stone wall, the cracks and the flying stones, the same as Stones.kt on Android: the same
// seeded generator, so both phones cut the same wall.

/// Kotlin's `Random(seed)` (XorWow), so seeds give the same numbers as on Android.
public struct DamRandom {
    private var x: UInt32, y: UInt32, z: UInt32 = 0, w: UInt32 = 0, v: UInt32, addend: UInt32

    public init(_ seed: Int) {
        let seed1 = UInt32(truncatingIfNeeded: seed)
        let seed2: UInt32 = seed < 0 ? .max : 0
        x = seed1
        y = seed2
        v = ~seed1
        addend = (seed1 << 10) ^ (seed2 >> 4)
        for _ in 0..<64 { _ = next() }
    }

    private mutating func next() -> UInt32 {
        var t = x
        t ^= t >> 2
        x = y
        y = z
        z = w
        let v0 = v
        w = v0
        t = (t ^ (t << 1)) ^ v0 ^ (v0 << 4)
        v = t
        addend = addend &+ 362_437
        return t &+ addend
    }

    /// 0 ..< 1.
    public mutating func float() -> Double { Double(next() >> 8) / Double(1 << 24) }

    /// 0 ..< bound.
    public mutating func int(_ bound: Int) -> Int {
        let n = UInt32(bound)
        if n & (~n &+ 1) == n {
            let bits = n.trailingZeroBitCount
            let raw = next()
            return bits == 0 ? 0 : Int(raw >> (32 - bits))
        }
        while true {
            let bits = next() >> 1
            let value = bits % n
            if Int32(truncatingIfNeeded: bits &- value &+ (n - 1)) >= 0 { return Int(value) }
        }
    }
}

/// One stone, in fractions of the wall (0..1), so the layout does not depend on the screen.
public struct Stone: Equatable, Sendable {
    public var course: Int
    public var x, y, w, h: Double
    public var tone: Double
    public var moss: Bool
}

/// Courses from the top (0) to the bottom, running bond, no overlaps, the full width covered.
public func stoneLayout(courses: Int, perCourse: Int, seed: Int = 7) -> [Stone] {
    var random = DamRandom(seed)
    let heights = (0..<courses).map { _ in 0.85 + random.float() * 0.3 }
    let total = heights.reduce(0, +)
    var out: [Stone] = []
    var y = 0.0
    for c in 0..<courses {
        let h = heights[c] / total
        // Odd courses start with a half stone, so joints never line up.
        var widths = (0..<(perCourse + c % 2)).map { _ in 0.75 + random.float() * 0.5 }
        if c % 2 == 1 {
            widths[0] /= 2
            widths[widths.count - 1] /= 2
        }
        let sum = widths.reduce(0, +)
        var x = 0.0
        for (i, raw) in widths.enumerated() {
            let w = i == widths.count - 1 ? 1 - x : raw / sum
            let tone = random.float()
            let moss = random.float() < 0.16
            out.append(Stone(course: c, x: x, y: y, w: w, h: h, tone: tone, moss: moss))
            x += w
        }
        y += h
    }
    return out
}

public struct DamPoint: Equatable, Sendable {
    public var x, y: Double
    public init(_ x: Double, _ y: Double) {
        self.x = x
        self.y = y
    }
}

/// A crack: a polyline in fractions of the wall that appears between `from` and `to` of the damage.
public struct Crack: Equatable, Sendable {
    public var points: [DamPoint]
    public var from, to, weight: Double
}

private func growCrack(_ out: inout [Crack], _ random: inout DamRandom, start: DamPoint, angle: Double, length: Double,
                       from: Double, weight: Double, depth: Int) {
    let steps = 6
    var a = angle
    var p = start
    var points = [p]
    for _ in 0..<steps {
        a += (random.float() - 0.5) * 0.9
        // Screens are about twice as tall as wide: halve the vertical step so cracks look even.
        p = DamPoint(p.x + cos(a) * length / Double(steps), p.y + sin(a) * length / Double(steps) * 0.55)
        points.append(p)
    }
    let to = min(1, from + 0.35)
    out.append(Crack(points: points, from: from, to: to, weight: weight))
    guard depth > 0 else { return }
    for k in 1...2 {
        let at = 1 + random.int(steps - 1)
        let side: Double = k == 1 ? 1 : -1
        let turned = a + side * (0.6 + random.float() * 0.6)
        growCrack(&out, &random, start: points[at], angle: turned, length: length * 0.6,
                  from: from + (to - from) * Double(at) / Double(steps), weight: weight * 0.6, depth: depth - 1)
    }
}

/// Cracks spread from a point near the middle; each branch starts when its parent reaches it.
public func crackPattern(seed: Int = 11) -> [Crack] {
    var random = DamRandom(seed)
    var out: [Crack] = []
    // 3 steps of 7 at a time, so the damage jumps around instead of turning like a clock hand.
    for i in 0..<7 {
        let angle = Double(i * 3 % 7) * 6.283 / 7 + random.float() * 0.5
        growCrack(&out, &random, start: DamPoint(0.52, 0.42), angle: angle, length: 0.62,
                  from: Double(i) * 0.07, weight: 1, depth: 2)
    }
    return out
}

/// A stone thrown out by the flood: start, velocity (screens per second) and spin (radians per second).
public struct FlyingStone: Equatable, Sendable {
    public var stone: Stone
    public var vx, vy, spin: Double
}

public func flyingStones(seed: Int = 5) -> [FlyingStone] {
    var random = DamRandom(seed)
    return stoneLayout(courses: 9, perCourse: 5, seed: seed).map { s in
        let dx = s.x + s.w / 2 - 0.5
        let dy = s.y + s.h / 2 - 0.45
        let far = max(0.12, (dx * dx + dy * dy).squareRoot())
        let push = 0.5 + random.float() * 0.9
        let spin = (random.float() - 0.5) * 9
        return FlyingStone(stone: s, vx: dx / far * push, vy: dy / far * push * 0.8 - 0.55, spin: spin)
    }
}
