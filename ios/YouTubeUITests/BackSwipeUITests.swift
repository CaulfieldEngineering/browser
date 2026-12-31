import XCTest

extension XCUIApplication {
    /// The page's place on the screen: the app has a small web view of its own beside it.
    var page: CGRect { webViews.allElementsBoundByIndex.map(\.frame).max { $0.width * $0.height < $1.width * $1.height } ?? .zero }
}

/// The swipe from the left edge goes to the page before on a page like YouTube's watch page, where the player takes
/// every touch for itself and the comments scroll sideways (Fixtures/back2.html): from both places.
final class BackSwipeUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testTheEdgeSwipeGoesBackFromThePlayerAndTheComments() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-ytFixture", "http://127.0.0.1:8765/back1.html"]
        app.launch()
        for (place, height) in [("the player", 110.0), ("the comments", 300.0)] {
            let link = app.webViews.links["Open the video page"]
            XCTAssertTrue(link.waitForExistence(timeout: 30))
            link.tap()
            let player = app.webViews.staticTexts["Video page player"]
            XCTAssertTrue(player.waitForExistence(timeout: 15))
            let web = app.page
            let start = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 1, dy: web.minY + height))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: web.width * 0.85, dy: 0)))
            XCTAssertTrue(link.waitForExistence(timeout: 10), "back from \(place)")
            XCTAssertTrue(player.waitForNonExistence(timeout: 10), "the page before is the one shown")
        }
    }
}
