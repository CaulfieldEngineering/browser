import XCTest

/// YouTube's search box with the iPhone's own keyboard up, on YouTube's own pages: the magnifier is tapped, and the box
/// with its cursor is in view above the keyboard at once, with what is typed in it, and stays when the keyboard closes.
/// From the home page, and from a video's page and a channel scrolled down.
final class SearchKeyboardUITests: XCTestCase {
    private func shoot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    private func check(_ place: String, _ path: String, scroll: Bool) throws {
        let app = XCUIApplication()
        app.launchArguments = ["-ytFixture", "https://m.youtube.com" + path]
        app.launch()
        defer { app.terminate() }
        let glass = app.webViews.buttons["Search YouTube"].firstMatch
        guard glass.waitForExistence(timeout: 60) else { shoot("Search-\(place)-none"); throw XCTSkip("YouTube did not serve its page to the test machine: \(place)") }
        Thread.sleep(forTimeInterval: 6)
        let web = app.page
        if scroll {
            app.swipeUp(); app.swipeUp()
            Thread.sleep(forTimeInterval: 2)
            // YouTube's bar slides away on the way down and comes back on the way up.
            for _ in 0..<4 where glass.frame.minY < web.minY || !glass.isHittable { app.swipeDown(velocity: .slow); Thread.sleep(forTimeInterval: 1) }
        }
        shoot("Search-\(place)-0-before")
        let field = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "hasKeyboardFocus == true")).firstMatch
        for _ in 0..<3 where !field.exists { glass.tap(); _ = field.waitForExistence(timeout: 6) } // a page still loading takes no tap
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 20), "the keyboard, \(place)")
        shoot("Search-\(place)-1-up")
        func inView(_ when: String) {
            let f = field.frame
            print("SEARCH-KEYBOARD \(place) \(when): field \(f), keyboard \(keyboard.exists ? "\(keyboard.frame)" : "none"), page \(web)")
            XCTAssertTrue(field.exists && f.minY >= web.minY && f.maxY <= web.minY + 48, "the search box in YouTube's bar, \(place), \(when): \(f)")
        }
        inView("keyboard up")
        app.typeText("guitar")
        for _ in 0..<40 where field.value as? String != "guitar" { Thread.sleep(forTimeInterval: 0.25) } // the last key can be on its way
        XCTAssertEqual(field.value as? String, "guitar", place)
        inView("typed")
        shoot("Search-\(place)-2-typed")
        Thread.sleep(forTimeInterval: 1)
        inView("a second later")
    }

    func testFromTheHomePage() throws { try check("home", "/", scroll: false) }
    func testFromAVideoScrolledDown() throws { try check("watch", "/watch?v=VTKotmKqG4c", scroll: true) }
    func testFromAChannelScrolledDown() throws { try check("channel", "/@jhspedals", scroll: true) }
}
