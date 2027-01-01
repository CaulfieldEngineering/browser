import XCTest

/// The sleep timer on the real app in the simulator, with the fixture page's video (Fixtures/bg.html; the small window's
/// case is in SmallWindowUITests, on the iPad). `-ytSleepIn` sets a timer of so many seconds as the page loads.
final class SleepTimerUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func launch(_ seconds: Int?) throws -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-ytFixture", "http://127.0.0.1:8765/bg.html"] + (seconds.map { ["-ytSleepIn", "\($0)"] } ?? [])
        // On a slow Mac the video can take longer to start than the timer runs. Then the tap that starts it comes after the
        // end, and a tap plays: that says nothing of the timer, so the app is started again. Three times at most.
        for _ in 0..<3 {
            let start = Date()
            app.launch()
            XCTAssertTrue(PageState.playing(app), "the video plays: \(String(describing: PageState.read(app)))")
            if seconds.map({ Date().timeIntervalSince(start) < Double($0) - 5 }) ?? true { return app }
            print("SLEEP the video took \(Int(Date().timeIntervalSince(start))) s to start: once more")
            app.terminate()
        }
        XCTFail("the video never started before the timer's end")
        return app
    }

    private func lock() { XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton")) }
    private func unlock(_ app: XCUIApplication) {
        lock(); Thread.sleep(forTimeInterval: 1)
        XCUIDevice.shared.press(.home); Thread.sleep(forTimeInterval: 1)
        app.activate(); Thread.sleep(forTimeInterval: 4)
    }

    /// Stopped once, at the time, and not played again by coming back to the app or by leaving it once more.
    private func stopped(_ app: XCUIApplication, _ what: String, at seconds: Int) throws {
        let s = try XCTUnwrap(PageState.read(app))
        print("SLEEP \(what): \(s), stopped at \(s.ran) s for \(seconds)")
        XCTAssertFalse(s.playing, "\(what): \(s)")
        // From the page's load, when the timer was set; the sound fades for five seconds.
        XCTAssertTrue((seconds...seconds + 15).contains(s.ran), "\(what): stopped at \(s.ran) s")
        XCUIDevice.shared.press(.home); Thread.sleep(forTimeInterval: 4)
        app.activate(); Thread.sleep(forTimeInterval: 3)
        let again = try XCTUnwrap(PageState.read(app))
        XCTAssertFalse(again.playing, "\(what), left and back: \(again)")
        XCTAssertEqual(again.ran, s.ran, "nothing played meanwhile")
    }

    func testItEndsInThePage() throws {
        let app = try launch(30)
        XCTAssertTrue(PageState.wait(app, 60) { !$0.playing })
        Thread.sleep(forTimeInterval: 3)
        try stopped(app, "in the page", at: 30)
        // By hand it plays.
        app.webViews.buttons["Play"].firstMatch.tap()
        XCTAssertTrue(PageState.wait(app, 10) { $0.playing }, "a tap plays it")
    }

    func testItEndsInSoundOnly() throws {
        let app = try launch(30)
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 45)
        app.activate(); Thread.sleep(forTimeInterval: 4)
        try stopped(app, "sound only", at: 30)
    }

    func testItEndsWithThePhoneLocked() throws {
        let app = try launch(30)
        lock()
        Thread.sleep(forTimeInterval: 45)
        unlock(app)
        try stopped(app, "locked", at: 30)
    }

    /// The real three hours with the phone locked: run by itself (TEST_RUNNER_SLEEP_HOURS), not in every build.
    func testThreeHoursLocked() throws {
        guard let hours = ProcessInfo.processInfo.environment["SLEEP_HOURS"].flatMap(Double.init) else { throw XCTSkip("only when asked for") }
        let seconds = Int(hours * 3600), app = try launch(seconds)
        lock()
        let end = Date().addingTimeInterval(Double(seconds) + 30)
        while Date() < end { Thread.sleep(forTimeInterval: 20); _ = XCUIDevice.shared.orientation }
        unlock(app)
        try stopped(app, "\(hours) h locked", at: seconds)
    }

    /// Set from the player's moon and from the app's menu, changed and turned off.
    func testTheListFromTheMoon() throws {
        let app = try launch(nil)
        let moon = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sleep timer'")).firstMatch
        XCTAssertTrue(moon.waitForExistence(timeout: 20))
        moon.tap()
        let rows = ["Off", "15 minutes", "30 minutes", "45 minutes", "1 hour", "2 hours", "3 hours", "End of this video"]
        XCTAssertTrue(app.staticTexts["3 hours"].waitForExistence(timeout: 20))
        for row in rows { XCTAssertTrue(app.staticTexts[row].exists, row) }
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "Sleep-list"; shot.lifetime = .keepAlways; add(shot)
        app.staticTexts["3 hours"].tap()
        XCTAssertTrue(app.webViews.buttons["Sleep timer, 3h left"].waitForExistence(timeout: 20), moon.label)
        let on = XCTAttachment(screenshot: app.screenshot()); on.name = "Sleep-on"; on.lifetime = .keepAlways; add(on)
        moon.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label ENDSWITH ' left'")).firstMatch.waitForExistence(timeout: 20))
        let set = XCTAttachment(screenshot: app.screenshot()); set.name = "Sleep-list-on"; set.lifetime = .keepAlways; add(set)
        app.staticTexts["End of this video"].tap()
        XCTAssertTrue(app.webViews.buttons["Sleep timer, end of this video"].waitForExistence(timeout: 20), moon.label)
        moon.tap()
        XCTAssertTrue(app.staticTexts["Off"].waitForExistence(timeout: 20))
        app.staticTexts["Off"].tap()
        XCTAssertTrue(app.webViews.buttons["Sleep timer"].waitForExistence(timeout: 20), moon.label)
    }
}
