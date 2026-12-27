import SwiftUI
import UIKit

struct MainTabsView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        TabView(selection: tabBinding) {
            tab(.dam, "Đập", .dam) { HomeView() }
            tab(.guardList, "Canh giữ", .wall) { GuardView() }
            tab(.focus, "Tập trung", .turbine) { FocusView() }
            tab(.stats, "Thống kê", .chart) { StatsView() }
            tab(.me, "Tôi", .person) { MeView() }
        }
    }

    private func tab<Content: View>(_ tag: AppTab, _ title: String, _ icon: DamIcon,
                                    @ViewBuilder content: () -> Content) -> some View {
        content()
            .modifier(TabEntrance(motion: model.motionAllowed))
            .tabItem {
                TabIcons.image(icon)
                Text(title)
            }
            .tag(tag)
    }

    private var tabBinding: Binding<AppTab> {
        Binding(
            get: { model.selectedTab },
            set: { model.selectedTab = $0 })
    }
}

/// A tab comes in with a short cross-fade and a small rise.
private struct TabEntrance: ViewModifier {
    var motion: Bool
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown || !motion ? 0 : 7)
            .background(Theme.bg.ignoresSafeArea())
            .onAppear { withAnimation(.easeOut(duration: 0.22)) { shown = true } }
            .onDisappear { shown = false }
    }
}

/// The tab bar wants images: the icons drawn once as templates.
@MainActor
enum TabIcons {
    private static var cache: [DamIcon: Image] = [:]

    static func image(_ icon: DamIcon) -> Image {
        if let image = cache[icon] { return image }
        let side: CGFloat = 25
        let drawn = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { renderer in
            let context = renderer.cgContext
            context.scaleBy(x: side / 24, y: side / 24)
            context.addPath(icon.strokes.cgPath)
            context.setLineWidth(1.8)
            context.setLineCap(.round)
            context.setLineJoin(.round)
            context.setStrokeColor(UIColor.white.cgColor)
            context.setFillColor(UIColor.white.cgColor)
            context.drawPath(using: icon.filled ? .fill : .stroke)
        }
        let image = Image(uiImage: drawn.withRenderingMode(.alwaysTemplate))
        cache[icon] = image
        return image
    }
}
