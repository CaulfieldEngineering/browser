import UIKit
import XCTest

/// The small window by default, with real touches on the real app: the Home swipe while the video plays in the page. The
/// window itself is outside the app; the page says how its video was shown meanwhile. The iPhone simulator has no picture
/// in picture, so these run on an iPad simulator (ios-build.yml builds the app for both kinds for this one step).
final class SmallWindowUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .phone, "no picture in picture in the iPhone simulator")
    }

    private func open(_ query: String = "", _ extra: [String] = []) throws {
        app = XCUIApplication()
        app.launchArguments = ["-ytFixture", "http://127.0.0.1:8765/bg.html" + query] + extra
        app.launch()
        XCTAssertTrue(PageState.playing(app), "the video plays: \(String(describing: PageState.read(app)))")
    }

    private func swipeHome(_ speed: CGFloat, to height: CGFloat) {
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.999)).press(
            forDuration: 0.02, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: height)),
            withVelocity: XCUIGestureVelocity(speed), thenHoldForDuration: 0)
    }

    /// Back in the page, at the same place, playing; what happened since `before`.
    private func back(_ what: String, _ before: PageState, _ start: Date) throws -> PageState {
        XCTAssertTrue(PageState.wait(app, 8) { $0.mode == "inline" }, "\(what): back in the page")
        Thread.sleep(forTimeInterval: 2)
        let now = try XCTUnwrap(PageState.read(app)), s = now.since(before)
        print("SMALL-WINDOW \(what): \(s)")
        XCTAssertEqual(s.heard, 0, "\(what): the page did not hear of it")
        XCTAssertTrue(s.playing, "\(what): and plays on: \(s)")
        // (The clip is ten minutes long: one that starts over stands still there now and then in the simulator.)
        let off = now.time - before.time - Date().timeIntervalSince(start)
        if abs(off) > 2.5 {
            let a = PageState.text(app); Thread.sleep(forTimeInterval: 3)
            print("SMALL-WINDOW \(what) stands still: \(a) ... \(PageState.text(app))")
        }
        XCTAssertEqual(off, 0, accuracy: 2.5, "\(what): it played on throughout, and was not loaded anew")
        return s
    }

    /// Until it was in the window twice: this simulator takes most of a second for its first full screen, and a synthesized
    /// swipe ends in the app switcher now and then, where no window is due. Each time it plays on; through the window
    /// nothing pauses it.
    func testTheHomeSwipeOpensTheSmallWindow() throws {
        try open()
        var windows = 0
        for n in 1...6 where windows < 2 {
            let before = try XCTUnwrap(PageState.read(app)), start = Date()
            swipeHome(4500, to: 0.3)
            Thread.sleep(forTimeInterval: 5)
            let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); shot.name = "the small window on the Home Screen"; shot.lifetime = .keepAlways; add(shot)
            app.activate()
            let s = try back("swipe \(n)", before, start)
            if s.sawWindow { windows += 1; XCTAssertEqual(s.pauses, 0, "\(s)") } else {
                XCTAssertLessThan(s.gap, 500, "\(s)")
            }
        }
        XCTAssertEqual(windows, 2, "it was in the small window")
    }

    /// Closed by its own X the video stops, and is still stopped in the page.
    func testTheWindowsOwnXStopsTheVideo() throws {
        let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        func tap(_ x: CGFloat, _ y: CGFloat) { home.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).tap() }
        for _ in 1...4 {
            try open()
            let before = try XCTUnwrap(PageState.read(app))
            swipeHome(4500, to: 0.3)
            Thread.sleep(forTimeInterval: 4)
            let width = home.frame.width
            tap(width - 190, 118) // the window's buttons come up
            Thread.sleep(forTimeInterval: 0.6)
            tap(width - 335, 48)
            Thread.sleep(forTimeInterval: 5)
            app.activate()
            Thread.sleep(forTimeInterval: 4)
            let s = try XCTUnwrap(PageState.read(app)).since(before)
            print("SMALL-WINDOW its X: \(s)")
            guard s.sawWindow else { continue } // (no window, no X)
            return XCTAssertFalse(s.playing, "\(s)")
        }
        XCTFail("the small window never opened")
    }

    /// Too quick for this simulator: the window opens or the sound goes on, and either way the video is not stopped.
    func testAQuickFlickTwice() throws {
        try open()
        for n in 1...2 {
            let before = try XCTUnwrap(PageState.read(app)), start = Date()
            swipeHome(15000, to: 0.6)
            Thread.sleep(forTimeInterval: 4)
            // By its icon, unless the small window lies over it.
            let icon = XCUIApplication(bundleIdentifier: "com.apple.springboard").icons["YouTube"].firstMatch
            if icon.isHittable { icon.tap() } else { app.activate() }
            let s = try back("flick \(n)", before, start)
            XCTAssertLessThan(s.gap, 500, "\(s)")
        }
    }

    /// Back by the window's own button: iOS then puts the video into full screen itself, and it goes on into the page. The
    /// next swipe opens the window again. (Not every swipe opens one here; the button counts only where one did.)
    func testBackByTheWindowsOwnButtonAndOutAgain() throws {
        try open()
        let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        func tap(_ x: CGFloat, _ y: CGFloat) { home.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).tap() }
        var buttons = 0, again = 0
        for n in 1...10 where buttons < 2 || again < 1 {
            let before = try XCTUnwrap(PageState.read(app)), start = Date()
            swipeHome(4500, to: 0.3)
            Thread.sleep(forTimeInterval: 4)
            let width = home.frame.width
            tap(width - 190, 118) // the window's buttons come up
            Thread.sleep(forTimeInterval: 0.6)
            tap(width - 48, 48)
            Thread.sleep(forTimeInterval: 2)
            let byButton = app.state == .runningForeground
            app.activate()
            let s = try back("button \(n), by its button \(byButton)", before, start)
            XCTAssertLessThan(s.gap, 500, "\(s)")
            if s.sawWindow, buttons > 0 { again += 1 }
            if s.sawWindow, byButton { buttons += 1 }
        }
        XCTAssertGreaterThanOrEqual(buttons, 2, "back by the window's own button")
        XCTAssertGreaterThanOrEqual(again, 1, "and out again to the window")
    }

    /// The sleep timer runs out in the small window: the video stops there, and is not played again by coming back.
    func testTheSleepTimerEndsInTheSmallWindow() throws {
        for n in 1...4 {
            try open("", ["-ytSleepIn", "70"])
            let start = Date()
            // Once out and back first: the first full screen after the app's start is often too slow here for a window.
            swipeHome(4500, to: 0.3)
            Thread.sleep(forTimeInterval: 3)
            app.activate()
            XCTAssertTrue(PageState.wait(app, 8) { $0.mode == "inline" })
            Thread.sleep(forTimeInterval: 2)
            let before = try XCTUnwrap(PageState.read(app))
            XCTAssertTrue(before.playing, "\(before)")
            swipeHome(4500, to: 0.3)
            Thread.sleep(until: start.addingTimeInterval(82))
            app.activate()
            Thread.sleep(forTimeInterval: 4)
            let s = try XCTUnwrap(PageState.read(app))
            print("SLEEP small window \(n): \(s), windows \(s.windows - before.windows), stopped at \(s.ran) s")
            XCTAssertFalse(s.playing, "\(s)")
            XCTAssertTrue((70...85).contains(s.ran), "\(s.ran)")
            if s.windows > before.windows { return }
        }
        XCTFail("the small window never opened")
    }

    /// Left before the video is up in full screen: WebKit pauses it there, and it plays on.
    func testLeftHalfwayToFullScreen() throws {
        try open("", ["-ytLeaveHalfway"])
        for n in 1...3 {
            let before = try XCTUnwrap(PageState.read(app))
            swipeHome(4500, to: 0.3)
            Thread.sleep(forTimeInterval: 8)
            app.activate()
            XCTAssertTrue(PageState.wait(app, 8) { $0.mode == "inline" }, "halfway \(n): back in the page")
            Thread.sleep(forTimeInterval: 2)
            let now = try XCTUnwrap(PageState.read(app)), s = now.since(before)
            print("SMALL-WINDOW halfway \(n): \(s)")
            XCTAssertTrue(s.playing, "\(s)")
            XCTAssertLessThan(s.gap, 4000, "\(s)")
        }
    }

    func testAPausedVideoStartsNothing() throws {
        try open("?pause=25")
        XCTAssertTrue(PageState.wait(app, 40) { !$0.playing })
        swipeHome(4500, to: 0.3)
        Thread.sleep(forTimeInterval: 4)
        app.activate()
        let s = try XCTUnwrap(PageState.read(app))
        XCTAssertFalse(s.sawWindow || s.playing, "\(s)")
    }

    func testATapAtTheEdgeLeavesTheVideoInThePage() throws {
        try open()
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.995)).tap()
        Thread.sleep(forTimeInterval: 3)
        let s = try XCTUnwrap(PageState.read(app))
        XCTAssertTrue(s.playing && s.mode == "inline" && !s.sawWindow, "\(s)")
    }

    /// The Home button is no swipe: no window, the sound goes on.
    func testLeftWithoutASwipeTheSoundGoesOn() throws {
        try open()
        let before = try XCTUnwrap(PageState.read(app))
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 5)
        app.activate()
        Thread.sleep(forTimeInterval: 1)
        let s = try XCTUnwrap(PageState.read(app)).since(before)
        print("SMALL-WINDOW home button: \(s)")
        XCTAssertTrue(s.playing && s.pauses == 0 && !s.sawWindow, "\(s)")
    }
}

/// The fixture page's own line about its video (Fixtures/bg.html).
struct PageState: CustomStringConvertible {
    let playing: Bool, time: Double, hiddenPauses: Int, pauses: Int, gap: Int, mode: String, heard: Int, windows: Int
    /// The last pause, in seconds from the page's load.
    var ran = 0
    var sawWindow: Bool { windows > 0 }
    var description: String { "playing \(playing) at \(time) s, hidden pauses \(hiddenPauses), pauses \(pauses), silence \(gap) ms, \(mode), heard \(heard), window \(sawWindow)" }

    /// The pauses and the silence after `before`.
    func since(_ b: PageState) -> PageState {
        PageState(playing: playing, time: time, hiddenPauses: hiddenPauses - b.hiddenPauses, pauses: pauses - b.pauses, gap: gap - b.gap, mode: mode, heard: heard, windows: windows - b.windows, ran: ran)
    }

    static func text(_ app: XCUIApplication) -> String {
        let el = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'state ' OR value BEGINSWITH 'state '")).firstMatch
        guard el.waitForExistence(timeout: 2) else { return "" }
        return el.label.hasPrefix("state ") ? el.label : (el.value as? String ?? "")
    }

    static func read(_ app: XCUIApplication) -> PageState? {
        let text = text(app)
        // state playing 12.3 hiddenpauses 0 pauses 0 gap 0 mode inline heard 0 window 0
        let p = text.split(separator: " ").map(String.init)
        guard p.count >= 15, let t = Double(p[2]), let h = Int(p[4]), let n = Int(p[6]), let g = Int(p[8]), let heard = Int(p[12]), let windows = Int(p[14]) else { return nil }
        return PageState(playing: p[1] == "playing", time: t, hiddenPauses: h, pauses: n, gap: g, mode: p[10], heard: heard, windows: windows, ran: p.count > 16 ? Int(p[16]) ?? 0 : 0)
    }

    /// The video plays: by itself, or at a tap on Play (WebKit may refuse a page's own start).
    static func playing(_ app: XCUIApplication) -> Bool {
        for _ in 0..<12 {
            if wait(app, 8, { $0.playing && $0.time >= 2 }) { return true }
            let play = app.webViews.buttons["Play"].firstMatch
            if read(app)?.playing == false, play.exists { play.tap() }
        }
        return false
    }

    static func wait(_ app: XCUIApplication, _ seconds: TimeInterval, _ ok: (PageState) -> Bool) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end { if let s = read(app), ok(s) { return true }; Thread.sleep(forTimeInterval: 0.3) }
        return false
    }
}
