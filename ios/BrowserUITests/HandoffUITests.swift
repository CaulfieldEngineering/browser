import XCTest

/// The Browser and the Instagram app as two real apps on the simulator (the Facebook app is not on it): an Instagram
/// address opens in the Instagram app, a Facebook address stays in the Browser.
final class HandoffUITests: XCTestCase {
    private var instagram: XCUIApplication { XCUIApplication(bundleIdentifier: "com.caulfieldengineering.instagram") }
    private var springboard: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.springboard") }

    override func setUp() { continueAfterFailure = false }

    private func keep(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name; shot.lifetime = .keepAlways; add(shot)
    }

    private func start(_ address: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-openAddress", address]
        app.launch()
        return app
    }

    /// iOS may ask once whether one app may open another.
    private func answer(_ button: String) -> Bool {
        let b = springboard.alerts.buttons[button]
        guard b.waitForExistence(timeout: 6) else { return false }
        keep("The phone asks first")
        b.tap()
        return true
    }

    func testAnInstagramAddressOpensInTheInstagramApp() {
        instagram.terminate()
        _ = start("https://www.instagram.com/instagram/")
        print("HANDOFF asked first: \(answer("Open"))")
        XCTAssertTrue(instagram.wait(for: .runningForeground, timeout: 20), "the Instagram app is in front")
        Thread.sleep(forTimeInterval: 6)
        XCTAssertEqual(instagram.state, .runningForeground, "and stays there: nothing sends it back")
        keep("Instagram opened from the Browser")
    }

    func testAFacebookAddressWithoutTheAppStaysInTheBrowser() {
        let app = start("https://www.facebook.com/facebook")
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 20))
        Thread.sleep(forTimeInterval: 8)
        XCTAssertEqual(app.state, .runningForeground, "the Browser keeps the page")
        keep("Facebook without its app, in the Browser")
    }
}
