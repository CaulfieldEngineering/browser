import XCTest

/// The phone's own full screen closed by hand, with the real player: WebKit pauses the video for it, and it plays on; one
/// paused by hand before stays paused. (Turning the phone upright does not close it.) On the iPhone simulator.
final class FullScreenUITests: XCTestCase {
    private var app: XCUIApplication!
    override func setUp() { continueAfterFailure = false }
    override func tearDown() { XCUIDevice.shared.orientation = .portrait }

    private func at(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate { app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)) }

    private func open() {
        app = XCUIApplication()
        app.launchArguments = ["-ytFixture", "http://127.0.0.1:8765/bg.html"]
        app.launch()
        XCTAssertTrue(PageState.playing(app), "the video plays: \(String(describing: PageState.read(app)))")
    }

    /// Into full screen and out by `out`; what happened to the video since. The fixture page writes its events down.
    private func close(_ what: String, wide: Bool = false, paused: Bool = false, _ out: () -> Void) throws -> PageState {
        let before = try XCTUnwrap(PageState.read(app))
        app.webViews.buttons["Full screen"].firstMatch.tap()
        Thread.sleep(forTimeInterval: 3)
        if wide { XCUIDevice.shared.orientation = .landscapeLeft; Thread.sleep(forTimeInterval: 2) }
        if paused { button("Play/Pause", 0.5, 0.53); Thread.sleep(forTimeInterval: 2) }
        out()
        Thread.sleep(forTimeInterval: 4)
        if wide { XCUIDevice.shared.orientation = .portrait; Thread.sleep(forTimeInterval: 2) }
        XCTAssertTrue(PageState.wait(app, 8) { $0.mode == "inline" }, "\(what): back in the page")
        let events = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'events'")).firstMatch.label
        let s = try XCTUnwrap(PageState.read(app)).since(before)
        print("FULL-SCREEN \(what): \(s) || \(events)")
        return s
    }

    /// The player's controls come up at a tap beside them, and go again after some seconds.
    private func button(_ name: String, _ x: CGFloat, _ y: CGFloat) {
        let b = app.buttons[name].firstMatch
        if !(b.exists && b.isHittable) { at(0.5, 0.2).tap(); Thread.sleep(forTimeInterval: 0.5) }
        if b.exists { b.tap() } else { at(x, y).tap() }
    }
    private func x() { button("Close Button", 0.11, 0.105) }
    private func swipe() { at(0.5, 0.35).press(forDuration: 0.05, thenDragTo: at(0.5, 0.95), withVelocity: .fast, thenHoldForDuration: 0) }

    private func playsOn(_ s: PageState) {
        XCTAssertTrue(s.playing, "\(s)")
        XCTAssertLessThan(s.gap, 500, "\(s)")
    }

    func testClosedAtTheXItPlaysOn() throws {
        open()
        for n in 1...3 { playsOn(try close("X \(n)", x)) }
        playsOn(try close("X, sideways", wide: true, x))
    }

    func testSwipedDownItPlaysOn() throws {
        open()
        // Here nothing pauses it at all.
        for n in 1...3 { let s = try close("swipe \(n)", swipe); playsOn(s); XCTAssertEqual(s.pauses, 0, "\(s)") }
        playsOn(try close("swipe, sideways", wide: true, swipe))
    }

    func testPausedByHandItStaysPaused() throws {
        open()
        XCTAssertFalse(try close("paused, X", paused: true, x).playing)
        app.webViews.buttons["Play"].firstMatch.tap()
        XCTAssertTrue(PageState.wait(app, 10) { $0.playing })
        XCTAssertFalse(try close("paused, swipe", paused: true, swipe).playing)
    }
}
