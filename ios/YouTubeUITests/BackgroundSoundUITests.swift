import XCTest

/// Sound when the app is left, measured on the real app in the simulator. The app opens a fixture page served by the
/// test run (fixture-server.mjs, started by ios-build.yml): a video with sound whose page pauses it when it hears the
/// page is hidden, as YouTube's does. The video plays, the Home button is pressed, the app stays away, then comes back;
/// the page itself counts every pause and the silence between it and the next play.
final class BackgroundSoundUITests: XCTestCase {
    static let fixture = "http://127.0.0.1:8765/bg.html"
    static let away: TimeInterval = 10

    override func setUp() { continueAfterFailure = false }

    private func launchPlaying(_ extra: [String] = [], query: String = "") throws -> (XCUIApplication, PageState) {
        let app = XCUIApplication()
        app.launchArguments = ["-ytFixture", Self.fixture + query] + extra
        app.launch()
        XCTAssertTrue(PageState.playing(app), "the video plays before the app is left: \(String(describing: PageState.read(app)))")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "playing before leaving"; shot.lifetime = .keepAlways; add(shot)
        return (app, try XCTUnwrap(PageState.read(app)))
    }

    private func leave(_ app: XCUIApplication, _ before: PageState, _ what: String, lock: Bool = false) throws -> (PageState, Double) {
        if lock { XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton")) } else { XCUIDevice.shared.press(.home) }
        Thread.sleep(forTimeInterval: Self.away)
        if lock {
            // Awake and unlocked (the simulator has no passcode).
            XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton"))
            Thread.sleep(forTimeInterval: 1)
            XCUIDevice.shared.press(.home)
            Thread.sleep(forTimeInterval: 1)
        }
        app.activate()
        Thread.sleep(forTimeInterval: 2)
        // What happened since it was left: a page may start with a pause of its own (its autoplay refused, then Play).
        let after = try XCTUnwrap(PageState.read(app)).since(before)
        let note = "BACKGROUND-SOUND \(what): played \(String(format: "%.1f", after.time - before.time)) s, away \(Self.away) s; \(after)"
        print(note)
        let a = XCTAttachment(string: note); a.name = what; a.lifetime = .keepAlways; add(a)
        return (after, after.time - before.time)
    }

    /// The app's own handling: nothing pauses the video, neither as the app is left nor as it comes back.
    func testTheVideoIsNeverPausedWhenTheAppIsLeft() throws {
        let (app, before) = try launchPlaying()
        let (after, played) = try leave(app, before, "left")
        XCTAssertEqual(after.hiddenPauses, 0, "the page never heard it was hidden")
        XCTAssertEqual(after.pauses, 0, "no pause on leaving or coming back: \(after)")
        XCTAssertGreaterThanOrEqual(played, Self.away - 1, "it played on throughout")
        XCTAssertTrue(after.playing)
        // And once more: the view is back where it was, and may be left again.
        let (again, _) = try leave(app, try XCTUnwrap(PageState.read(app)), "left again")
        XCTAssertTrue(again.pauses == 0 && again.playing, "\(again)")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "back in the app"; shot.lifetime = .keepAlways; add(shot)
    }

    /// The side button, from inside the app.
    func testTheVideoPlaysOnWhenThePhoneIsLocked() throws {
        let (app, before) = try launchPlaying()
        let (after, played) = try leave(app, before, "locked", lock: true)
        XCTAssertTrue(after.playing, "\(after)")
        XCTAssertGreaterThanOrEqual(played, Self.away - 2, "\(after)")
    }

    /// A pause made while the app is away (the lock screen's, or the page's) stays a pause.
    func testAPauseWhileAwayStaysAPause() throws {
        // Left at 14 s, paused at 22 s: well after leaving and well before coming back, on a slow Mac too.
        let (app, _) = try launchPlaying(query: "?pause=22")
        XCTAssertTrue(PageState.wait(app, 30) { $0.playing && $0.time >= 14 })
        let before = try XCTUnwrap(PageState.read(app))
        XCTAssertTrue(before.playing && before.time < 19, "\(before)")
        let (after, _) = try leave(app, before, "paused while away")
        XCTAssertFalse(after.playing, "\(after)")
        XCTAssertEqual(after.pauses, 1, "\(after)")
    }

    /// The way before (paused by WebKit, played again by the app), and WebKit with nothing of ours: the measures the
    /// first test is read against. Recorded, not asserted on.
    func testBefore() throws {
        for (what, flag) in [("the way before", "-ytOldBackground"), ("nothing of ours", "-ytNoBackground")] {
            let (app, before) = try launchPlaying([flag])
            _ = try leave(app, before, what)
            app.terminate()
        }
    }
}
