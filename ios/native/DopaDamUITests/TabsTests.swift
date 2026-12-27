import XCTest

/// Every tab and every pushed page renders its content (also run on the smallest iPhone by CI).
final class TabsTests: UITestCase {
    func testEveryTabRenders() {
        launch(["-dopadam-reset", "-dopadam-seed", "stats"])
        let tabs: [(tab: String, marker: String, name: String)] = [
            ("Đập", "Tập trung 25 phút", "dam"),
            ("Canh giữ", "App đã gõ cửa", "guard"),
            ("Tập trung", "Lịch học cố định", "focus"),
            ("Thống kê", "Hay gõ cửa nhất", "statistics"),
            ("Tôi", "Giới thiệu", "me"),
        ]
        for item in tabs {
            openTab(item.tab)
            let marker = app.descendants(matching: .any)
                .matching(NSPredicate(format: "label CONTAINS %@", item.marker)).firstMatch
            // The marker may be below the first screen: look for it while scrolling.
            var swipes = 0
            while !marker.exists && swipes < 8 { app.swipeUp(); swipes += 1 }
            XCTAssertTrue(marker.exists, "\(item.tab): \"\(item.marker)\" is not on the page")
            scrollToTop()
            shot("tab \(item.name), top")
            app.swipeUp()
            shot("tab \(item.name), scrolled")
        }
    }

    func testEverySubPageRendersAndSwipesBack() {
        launch(["-dopadam-reset", "-dopadam-seed", "stats"])
        openTab("Tôi")
        for page in ["me.badges", "me.friction", "me.effects", "me.guide", "me.data", "me.about"] {
            tapScrolling(button(page))
            XCTAssertTrue(app.navigationBars.firstMatch.waitForExistence(timeout: 5), "\(page) did not open")
            shot("page \(page)")
            app.swipeUp()
            shot("page \(page), scrolled")
            // The system's swipe from the left edge.
            let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.0, dy: 0.5))
            edge.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)))
            XCTAssertTrue(button("me.badges").waitForExistence(timeout: 5), "\(page): the edge swipe did not go back")
        }
        openTab("Tập trung")
        tapScrolling(button("study.schedule"))
        XCTAssertTrue(app.staticTexts["Khung giờ hằng tuần"].waitForExistence(timeout: 5))
        shot("page schedule")
        goBack()
        XCTAssertTrue(button("study.go").waitForExistence(timeout: 5))
    }

    func testWarningScreensFitTheScreen() {
        launch(["-dopadam-reset", "-dopadam-warn", "Một ứng dụng có tên khá dài để thử xuống dòng"])
        XCTAssertTrue(text("warning.headline").waitForExistence(timeout: 10))
        XCTAssertTrue(button("warning.exit").isHittable)
        XCTAssertTrue(button("warning.alternative").isHittable)
        XCTAssertTrue(button("warning.enter").isHittable)
        shot("warning with a long app name")
    }

    func testNotificationPermissionButtonAsksTheSystem() {
        launch(["-dopadam-reset"])
        openSetting("me.guide")
        let request = button("Bật thông báo")
        tapScrolling(request)
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let alert = springboard.alerts.firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 10), "the system permission prompt did not appear")
        shot("system notification prompt")
        // "Allow" is the second button ("Cho phép" / "Allow").
        alert.buttons.element(boundBy: alert.buttons.count - 1).tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 5))
        XCTAssertTrue(app.staticTexts["Thông báo đã bật."].waitForExistence(timeout: 5))
        shot("guide after allowing notifications")
    }
}
