import XCTest

/// The full-screen states: introduction, the wall (with motion), the gate, "Vỡ đập!", an open visit, large text.
final class ScreensTests: UITestCase {
    func testIntroductionRunsOnceAndLeadsToTheTabs() {
        launch(["-dopadam-reset", "-dopadam-onboard"])
        let next = button("onboarding.next")
        XCTAssertTrue(next.waitForExistence(timeout: 10))
        for step in 1...4 {
            sleep(1) // past the cross-fade between steps
            shot("introduction \(step)")
            next.tap()
        }
        expectGone(next)
        XCTAssertTrue(button("home.focus").waitForExistence(timeout: 5))
        shot("home, first time")

        launch([])
        XCTAssertTrue(button("home.focus").waitForExistence(timeout: 10))
        XCTAssertFalse(button("onboarding.next").exists, "the introduction is shown once")
    }

    func testTheWallFallsTheGateOpensAndVaoIsRecorded() {
        launch(["-dopadam-reset", "-dopadam-warn", "DemoApp"], still: false)
        XCTAssertTrue(button("warning.exit").waitForExistence(timeout: 20))
        XCTAssertTrue(text("warning.headline").waitForExistence(timeout: 10))
        shot("wall landed, Vào locked")
        let enter = button("warning.enter")
        waitForEnabled(enter, true, timeout: 20)
        enter.tap()
        XCTAssertTrue(button("warning.minutes.15").waitForExistence(timeout: 10))
        shot("gate choice")
        button("warning.minutes.15").tap()
        XCTAssertTrue(text("warning.allowed").waitForExistence(timeout: 10))
        shot("gate open")
    }

    func testTimeUpIsShownOnce() {
        launch(["-dopadam-reset", "-dopadam-timeup"])
        let title = text("timeup.title")
        XCTAssertTrue(title.waitForExistence(timeout: 10))
        XCTAssertEqual(title.label, "Hết giờ YouTube")
        shot("time up")
        button("timeup.focus").tap()
        expectGone(title)
        XCTAssertTrue(button("study.stop").waitForExistence(timeout: 5))
        shot("focus running")

        launch([])
        XCTAssertTrue(app.tabBars.buttons["Đập"].waitForExistence(timeout: 10))
        XCTAssertFalse(text("timeup.title").exists)
    }

    func testTimeUpWithMotion() {
        launch(["-dopadam-reset", "-dopadam-timeup"], still: false)
        XCTAssertTrue(text("timeup.title").waitForExistence(timeout: 20))
        shot("the dam gives way")
        sleep(4)
        shot("time up, the dam rebuilt")
    }

    func testAnOpenVisitCanBeClosedFromHome() {
        launch(["-dopadam-reset", "-dopadam-visit", "15"])
        let close = button("home.close.YouTube")
        XCTAssertTrue(close.waitForExistence(timeout: 10))
        shot("home with an open visit")
        tapScrolling(close)
        expectGone(close)
        shot("visit closed")
    }

    func testLargeText() {
        let large = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityM"]
        launch(["-dopadam-reset", "-dopadam-seed", "stats"] + large)
        XCTAssertTrue(app.tabBars.buttons["Đập"].waitForExistence(timeout: 10))
        shot("large text, home")
        app.swipeUp()
        shot("large text, home scrolled")
        openTab("Tôi")
        XCTAssertTrue(button("me.badges").waitForExistence(timeout: 5))
        sleep(1)
        shot("large text, me")
        launch(["-dopadam-reset", "-dopadam-warn", "DemoApp"] + large)
        XCTAssertTrue(button("warning.exit").waitForExistence(timeout: 10))
        XCTAssertTrue(button("warning.exit").isHittable)
        shot("large text, warning")
    }
}
