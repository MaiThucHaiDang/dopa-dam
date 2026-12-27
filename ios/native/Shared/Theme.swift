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
        static let bg = RGB(0x07141B)
        static let surface = RGB(0x0E222C)
        static let surfaceRaised = RGB(0x16313E)
        static let accent = RGB(0x46CBEA)
        static let power = RGB(0xFFC65C)
        static let danger = RGB(0xFF8A66)
        static let waterDeep = RGB(0x0B3A55)
        static let foam = RGB(0xD9F5FF)
        static let stone = RGB(0x5C6E77)
        static let stoneLight = RGB(0x82959E)
        static let stoneDark = RGB(0x36454D)
    }

    static let bg = C.bg.color
    static let surface = C.surface.color
    static let surfaceRaised = C.surfaceRaised.color
    static let border = Color(hex: 0x264957)
    static let text = Color(hex: 0xEEF8FB)
    static let textMuted = Color(hex: 0xA9C3CD)
    static let textFaint = Color(hex: 0x83A0AC)
    static let accent = C.accent.color
    static let accentText = Color(hex: 0x04202A)
    static let accentSoft = Color(hex: 0x0F3E4F)
    static let power = C.power.color
    static let powerSoft = Color(hex: 0x3D3013)
    static let danger = C.danger.color
    static let dangerSoft = Color(hex: 0x43231A)
    static let waterDeep = C.waterDeep.color
    static let foam = C.foam.color
    static let stone = C.stone.color
    static let stoneLight = C.stoneLight.color
    static let stoneDark = C.stoneDark.color
    /// The dark slab text sits on when it lies over the wall or the scene.
    static let slab = Color(hex: 0x07151D)

    enum FontSize {
        static let caption: CGFloat = 12
        static let small: CGFloat = 14
        static let base: CGFloat = 16
        static let large: CGFloat = 19
        static let title: CGFloat = 27
        static let hero: CGFloat = 34
    }

    enum Radius {
        static let sm: CGFloat = 8
        static let md: CGFloat = 14
        static let lg: CGFloat = 22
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

    /// Be Vietnam Pro, growing with the system's text size.
    static func font(_ size: CGFloat, _ weight: Weight = .regular) -> Font {
        let style: Font.TextStyle = size >= 27 ? .title : size >= 19 ? .title3 : size >= 16 ? .body : .footnote
        return .custom(weight.rawValue, size: size, relativeTo: style)
    }

    /// For numbers and words that are part of a picture and must not grow out of it.
    static func fixedFont(_ size: CGFloat, _ weight: Weight = .bold) -> Font {
        .custom(weight.rawValue, fixedSize: size)
    }
}

extension Color {
    /// 0xRRGGBB in sRGB.
    init(hex: UInt32) {
        let c = RGB(hex)
        self.init(.sRGB, red: c.r, green: c.g, blue: c.b, opacity: 1)
    }
}
