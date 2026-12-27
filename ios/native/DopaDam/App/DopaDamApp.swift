import SwiftUI
import UIKit
import UserNotifications

@main
@MainActor
struct DopaDamApp: App {
    private var model: AppModel { AppModel.shared }

    init() {
        #if DEBUG
        DebugLaunch.run()
        #endif
        UNUserNotificationCenter.current().delegate = ForegroundNotifications.shared
        Self.styleBars()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .preferredColorScheme(.dark)
        }
    }

    /// The system's bars in the app's colours and font. The bars stay the system's own, so the swipe back from the
    /// edge stays interactive.
    private static func styleBars() {
        let text = UIColor(Theme.text)
        let navigation = UINavigationBarAppearance()
        navigation.configureWithOpaqueBackground()
        navigation.backgroundColor = UIColor(Theme.bg)
        navigation.shadowColor = .clear
        if let font = UIFont(name: Theme.Weight.semibold.rawValue, size: 17) {
            navigation.titleTextAttributes = [.font: font, .foregroundColor: text]
        }
        UINavigationBar.appearance().standardAppearance = navigation
        UINavigationBar.appearance().scrollEdgeAppearance = navigation
        UINavigationBar.appearance().compactAppearance = navigation

        let tabs = UITabBarAppearance()
        tabs.configureWithOpaqueBackground()
        tabs.backgroundColor = UIColor(Theme.surface)
        if let font = UIFont(name: Theme.Weight.semibold.rawValue, size: 10) {
            for item in [tabs.stackedLayoutAppearance, tabs.inlineLayoutAppearance, tabs.compactInlineLayoutAppearance] {
                item.normal.titleTextAttributes = [.font: font, .foregroundColor: UIColor(Theme.textFaint)]
                item.normal.iconColor = UIColor(Theme.textFaint)
                item.selected.titleTextAttributes = [.font: font, .foregroundColor: UIColor(Theme.accent)]
                item.selected.iconColor = UIColor(Theme.accent)
            }
        }
        UITabBar.appearance().standardAppearance = tabs
        UITabBar.appearance().scrollEdgeAppearance = tabs
    }
}
