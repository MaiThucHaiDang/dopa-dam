import SwiftUI

/// An sRGB colour that can be mixed (SwiftUI's own mix needs iOS 18).
struct RGB {
    var r, g, b: Double

    init(_ hex: UInt32) {
        r = Double((hex >> 16) & 0xFF) / 255
        g = Double((hex >> 8) & 0xFF) / 255
        b = Double(hex & 0xFF) / 255
    }

    init(r: Double, g: Double, b: Double) {
        self.r = r
        self.g = g
        self.b = b
    }

    func mix(_ other: RGB, _ t: Double) -> RGB {
        RGB(r: r + (other.r - r) * t, g: g + (other.g - g) * t, b: b + (other.b - b) * t)
    }

    var color: Color { Color(.sRGB, red: r, green: g, blue: b, opacity: 1) }
    func alpha(_ a: Double) -> Color { Color(.sRGB, red: r, green: g, blue: b, opacity: a) }
}

/// Dark theme values: shared/design-tokens/tokens.json plus the dam colours of the Android app.
enum Theme {
    enum C {
        static let bg = RGB(0x0F2B26)
        static let surface = RGB(0x17382F)
        static let surfaceRaised = RGB(0x21483E)
        static let accent = RGB(0x6BCBA9)
        static let power = RGB(0xF2BE4A)
        static let danger = RGB(0xF39A73)
        static let waterDeep = RGB(0x17695A)
        static let foam = RGB(0xDDF1E1)
        static let stone = RGB(0x8B8A7B)
        static let stoneLight = RGB(0xB8B4A1)
        static let stoneDark = RGB(0x55594F)
        static let silt = RGB(0xA44A2C)
        static let siltLight = RGB(0xD97848)
    }

    static let bg = C.bg.color
    static let surface = C.surface.color
    static let surfaceRaised = C.surfaceRaised.color
    static let border = Color(hex: 0x345C50)
    static let text = Color(hex: 0xF4EDDB)
    static let textMuted = Color(hex: 0xBFCBB9)
    static let textFaint = Color(hex: 0x9CAF9F)
    static let accent = C.accent.color
    static let accentText = Color(hex: 0x0B241F)
    static let accentSoft = Color(hex: 0x1D5647)
    static let power = C.power.color
    static let powerSoft = Color(hex: 0x443B18)
    static let danger = C.danger.color
    static let dangerSoft = Color(hex: 0x57301F)
    static let waterDeep = C.waterDeep.color
    static let foam = C.foam.color
    static let stone = C.stone.color
    static let stoneLight = C.stoneLight.color
    static let stoneDark = C.stoneDark.color
    static let silt = C.silt.color
    static let siltLight = C.siltLight.color

    /// An enamel sign on the wall: dark lettering on bone.
    enum Enamel {
        static let plate = Theme.text
        static let ink = Color(hex: 0x14322B)
        static let muted = Color(hex: 0x45584E)
        static let faint = Color(hex: 0x55665B)
        static let jade = Color(hex: 0x0D6352)
        static let jadeSoft = Color(hex: 0xBFE0CD)
        static let silt = Color(hex: 0xA13C1D)
    }

    /// The dark colour text sits on when it lies over the scene.
    static let slab = Color(hex: 0x0F2B26)

    enum FontSize {
        static let caption: CGFloat = 12
        static let small: CGFloat = 14
        static let base: CGFloat = 16
        static let large: CGFloat = 23
        static let title: CGFloat = 38
        static let hero: CGFloat = 46
    }

    enum Radius {
        static let sm: CGFloat = 3
        static let md: CGFloat = 5
        static let lg: CGFloat = 6
    }

    enum Space {
        static let xs: CGFloat = 4
        static let sm: CGFloat = 8
        static let md: CGFloat = 16
        static let lg: CGFloat = 24
        static let xl: CGFloat = 40
    }

    enum Weight: String {
        case regular = "BeVietnamPro-Regular"
        case semibold = "BeVietnamPro-SemiBold"
        case bold = "BeVietnamPro-Bold"
    }

    /// Barlow Condensed, the lettering of road and plant signs: titles and figures.
    private static let signage = "BarlowCondensed-SemiBold"

    /// Be Vietnam Pro for reading, the sign lettering from titles up. Grows with the system's text size.
    static func font(_ size: CGFloat, _ weight: Weight = .regular) -> Font {
        let style: Font.TextStyle = size >= 27 ? .title : size >= 19 ? .title3 : size >= 16 ? .body : .footnote
        return .custom(size >= 19 ? signage : weight.rawValue, size: size, relativeTo: style)
    }

    /// For numbers and words that are part of a picture and must not grow out of it.
    static func fixedFont(_ size: CGFloat, _ weight: Weight = .bold) -> Font {
        .custom(size >= 19 ? signage : weight.rawValue, fixedSize: size)
    }
}

extension Color {
    /// 0xRRGGBB in sRGB.
    init(hex: UInt32) {
        let c = RGB(hex)
        self.init(.sRGB, red: c.r, green: c.g, blue: c.b, opacity: 1)
    }
}
