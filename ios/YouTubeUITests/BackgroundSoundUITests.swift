import XCTest

/// Sound when the app is left, measured on the real app in the simulator. The app opens a fixture page served by the
/// test run (fixture-server.mjs, started by ios-build.yml): a video with sound whose page pauses it when it hears the
/// page is hidden, as YouTube's does. The video plays, the Home button is pressed, the app stays away, then comes back;
/// the page's own clock says how far the video got meanwhile.
final class BackgroundSoundUITests: XCTestCase {
    static let fixture = "http://127.0.0.1:8765/bg.html"
    static let away: TimeInterval = 10

    override func setUp() { continueAfterFailure = false }

    /// (playing, seconds into the video, times the page paused itself for being hidden)
    private func state(_ app: XCUIApplication) -> (playing: Bool, time: Double, hiddenPauses: Int)? {
        // The page's line as WebKit gives it to accessibility: a static text whose label (or value) is the line.
        let el = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'state ' OR value BEGINSWITH 'state '")).firstMatch
        guard el.waitForExistence(timeout: 2) else { return nil }
        let text = el.label.hasPrefix("state ") ? el.label : (el.value as? String ?? "")
        let parts = text.split(separator: " ").map(String.init) // state playing 12.3 hiddenpauses 0
        guard parts.count >= 5, let t = Double(parts[2]), let h = Int(parts[4]) else { return nil }
        return (parts[1] == "playing", t, h)
    }

    private func launchPlaying(_ extra: [String] = []) throws -> (XCUIApplication, Double) {
        let app = XCUIApplication()
        app.launchArguments = ["-ytFixture", Self.fixture] + extra
        app.launch()
        var s = state(app)
        let deadline = Date().addingTimeInterval(40)
        var tapped = false
        while Date() < deadline {
            s = state(app)
            if let s, s.playing, s.time >= 2 { break }
            if !tapped, Date() > deadline.addingTimeInterval(-30), app.buttons["Play"].exists { app.buttons["Play"].tap(); tapped = true }
            Thread.sleep(forTimeInterval: 0.5)
        }
        let start = try XCTUnwrap(s, "the fixture page did not show its state")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "playing before leaving"; shot.lifetime = .keepAlways; add(shot)
        XCTAssertTrue(start.playing, "the video plays before the app is left: \(start)")
        return (app, start.time)
    }

    /// With the app's own handling: the video keeps playing while the app is away.
    func testTheVideoPlaysOnWhenTheAppIsLeft() throws {
        let (app, before) = try launchPlaying()
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: Self.away)
        app.activate()
        let after = try XCTUnwrap(state(app))
        let played = after.time - before
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "back, played \(String(format: "%.1f", played)) s while away"; shot.lifetime = .keepAlways; add(shot)
        print("BACKGROUND-SOUND played \(played) s of \(Self.away) s away; page paused itself \(after.hiddenPauses) times")
        XCTAssertEqual(after.hiddenPauses, 0, "the page never heard it was hidden")
        XCTAssertGreaterThanOrEqual(played, Self.away - 3, "the video played on while the app was away (it played \(played) s of \(Self.away) s)")
        XCTAssertTrue(after.playing, "and it is still playing when the app is back")
    }

    /// What WebKit and the page do with nothing of ours (the app started with -ytNoBackground): the measure the test
    /// above is read against. Recorded, not asserted on: it is the simulator's behaviour, not the app's.
    func testBaselineWithNothingOfOurs() throws {
        let (app, before) = try launchPlaying(["-ytNoBackground"])
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: Self.away)
        app.activate()
        let after = try XCTUnwrap(state(app))
        let played = after.time - before
        print("BACKGROUND-SOUND baseline played \(played) s of \(Self.away) s away; page paused itself \(after.hiddenPauses) times")
        let note = XCTAttachment(string: "baseline: played \(played) s of \(Self.away) s away; the page paused itself \(after.hiddenPauses) times")
        note.name = "baseline"; note.lifetime = .keepAlways; add(note)
    }
}
