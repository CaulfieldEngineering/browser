import XCTest
import CryptoKit
@testable import Browser

/// The start page after time away (StartReturn.swift): the clock rules, the signed number, the launch, and the app
/// itself coming back to the front.
@MainActor
final class StartReturnTests: XCTestCase {
    private let boot = "boot-A"
    private func mark(_ mono: TimeInterval, _ wall: TimeInterval, boot: String? = nil) -> StartReturn.Mark {
        StartReturn.Mark(boot: boot ?? self.boot, mono: mono, wall: wall)
    }
    private let away: TimeInterval = 15 * 60

    // MARK: - The clock

    func testUnderTheLimitKeepsThePage() {
        XCTAssertFalse(StartReturn.shouldGreet(left: mark(1000, 5000), now: mark(1000 + 14 * 60, 5000 + 14 * 60), away: away))
    }

    func testAtTheLimitShowsTheStartPage() {
        XCTAssertTrue(StartReturn.shouldGreet(left: mark(1000, 5000), now: mark(1000 + 15 * 60, 5000 + 15 * 60), away: away))
    }

    func testClockSetBackDoesNotKeepThePage() {
        // 20 minutes by the monotonic clock; the date set back an hour.
        XCTAssertTrue(StartReturn.shouldGreet(left: mark(1000, 5000), now: mark(1000 + 20 * 60, 5000 - 3600), away: away))
    }

    func testClockSetForwardOnlyBringsItSooner() {
        XCTAssertTrue(StartReturn.shouldGreet(left: mark(1000, 5000), now: mark(1060, 5000 + 3600), away: away))
    }

    func testUnknownMeansTheStartPage() {
        XCTAssertTrue(StartReturn.shouldGreet(left: nil, now: mark(10, 10), away: away), "no mark")
        XCTAssertTrue(StartReturn.shouldGreet(left: mark(1000, 5000), now: mark(1010, 5010, boot: "boot-B"), away: away), "another boot")
        XCTAssertTrue(StartReturn.shouldGreet(left: mark(1000, 5000), now: mark(900, 5010), away: away), "monotonic went back")
        XCTAssertTrue(StartReturn.shouldGreet(left: mark(1000, 5000, boot: "unknown"), now: mark(1010, 5010, boot: "unknown"), away: away), "boot unknown")
    }

    func testTheMarkIsReadOnce() throws {
        let d = try XCTUnwrap(UserDefaults(suiteName: "StartReturnTests-\(UUID())"))
        StartReturn.noteLeft(mark(1000, 5000), defaults: d)
        XCTAssertEqual(StartReturn.left(defaults: d), mark(1000, 5000))
        XCTAssertFalse(StartReturn.cameBack(defaults: d, at: mark(1060, 5060)))
        XCTAssertNil(StartReturn.left(defaults: d))
        XCTAssertTrue(StartReturn.cameBack(defaults: d, at: mark(1070, 5070)), "a second coming back with no mark")
    }

    func testTheRealClocksMove() {
        let a = StartReturn.now()
        XCTAssertNotEqual(a.boot, "unknown")
        XCTAssertEqual(a.boot, StartReturn.bootSession())
        XCTAssertGreaterThan(a.mono, 0)
        XCTAssertGreaterThanOrEqual(StartReturn.monotonic(), a.mono)
    }

    // MARK: - The signed number

    private func signed(_ body: [String: Any], key: P256.Signing.PrivateKey) throws -> Data {
        let payload = String(data: try JSONSerialization.data(withJSONObject: body), encoding: .utf8)!
        let sig = try key.signature(for: Data(payload.utf8)).rawRepresentation.base64EncodedString()
        return try JSONSerialization.data(withJSONObject: ["payload": payload, "sig": sig])
    }
    private func config(_ version: Int, minutes: Any?) -> [String: Any] {
        var c: [String: Any] = ["kind": "filter-config", "schema": 1, "version": version, "settings": [:]]
        if let minutes { c["settings"] = ["startPage": ["awayMinutes": minutes]] }
        return c
    }

    func testTheSignedNumberIsTaken() throws {
        let key = P256.Signing.PrivateKey()
        let pub = key.publicKey.derRepresentation.base64EncodedString()
        let d = try XCTUnwrap(UserDefaults(suiteName: "StartReturnTests-\(UUID())"))
        XCTAssertTrue(StartReturn.take(signed: try signed(config(17, minutes: 20), key: key), defaults: d, key: pub))
        XCTAssertEqual(d.double(forKey: StartReturn.minutesKey), 20)
        // An older version is not taken.
        XCTAssertFalse(StartReturn.take(signed: try signed(config(16, minutes: 5), key: key), defaults: d, key: pub))
        XCTAssertEqual(d.double(forKey: StartReturn.minutesKey), 20)
        // A newer one without the number: back to the default.
        XCTAssertTrue(StartReturn.take(signed: try signed(config(18, minutes: nil), key: key), defaults: d, key: pub))
        XCTAssertEqual(d.object(forKey: StartReturn.minutesKey) as? Double, nil)
    }

    func testABadSignatureOrNumberIsRefused() throws {
        let key = P256.Signing.PrivateKey(), other = P256.Signing.PrivateKey()
        let pub = key.publicKey.derRepresentation.base64EncodedString()
        XCTAssertNil(StartReturn.read(signed: try signed(config(17, minutes: 20), key: other), key: pub), "another key")
        var o = try XCTUnwrap(JSONSerialization.jsonObject(with: try signed(config(17, minutes: 20), key: key)) as? [String: Any])
        o["payload"] = (o["payload"] as! String).replacingOccurrences(of: "20", with: "600")
        XCTAssertNil(StartReturn.read(signed: try JSONSerialization.data(withJSONObject: o), key: pub), "payload changed after signing")
        XCTAssertNil(StartReturn.read(signed: try signed(config(17, minutes: 0), key: key), key: pub)?.minutes, "zero minutes")
        XCTAssertNil(StartReturn.read(signed: try signed(config(17, minutes: "15"), key: key), key: pub)?.minutes, "not a number")
        var wrong = config(17, minutes: 20); wrong["kind"] = "other"
        XCTAssertNil(StartReturn.read(signed: try signed(wrong, key: key), key: pub), "not a filter config")
    }

    func testTheShippedKeyIsAP256Key() throws {
        XCTAssertNotNil(Data(base64Encoded: StartReturn.configKey).flatMap { try? P256.Signing.PublicKey(derRepresentation: $0) })
    }

    // MARK: - Launch

    func testLaunchAddsAStartPageAndKeepsEveryTab() {
        let a = Tab(url: URL(string: "https://example.com/a")), b = Tab(url: URL(string: "https://example.com/b"))
        let r = BrowserViewController.startPageFirst(([a, b], 1))
        XCTAssertEqual(r.tabs.count, 3)
        XCTAssertTrue(r.tabs[0] === a && r.tabs[1] === b)
        XCTAssertTrue(r.tabs[r.current].isStartPage)
    }

    func testLaunchReusesAnEmptyTab() {
        let a = Tab(url: URL(string: "https://example.com/a")), empty = Tab(url: nil), b = Tab(url: URL(string: "https://example.com/b"))
        let r = BrowserViewController.startPageFirst(([a, empty, b], 2))
        XCTAssertEqual(r.tabs.count, 3)
        XCTAssertTrue(r.tabs[r.current] === empty)
        let same = BrowserViewController.startPageFirst(([a, empty], 1))
        XCTAssertEqual(same.current, 1)
        XCTAssertEqual(same.tabs.count, 2)
    }

    // MARK: - The app coming back to the front

    private func eventually(within seconds: Double = 60, _ what: String, _ check: @escaping () -> Bool) async throws {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end {
            if check() { return }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        XCTFail("Not true within \(seconds) s: \(what)")
    }

    private func browser() async throws -> BrowserViewController {
        await ColdStart.waitOut(classifier: false)
        var found: BrowserViewController?
        try await eventually(within: 15, "the app shows its browser window") {
            found = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
                .flatMap(\.windows).compactMap { $0.rootViewController as? BrowserViewController }.first
            return found != nil
        }
        return try XCTUnwrap(found)
    }

    /// A page in the open tab (a test page under an https address, nothing fetched).
    private func showPage(_ browser: BrowserViewController) async throws -> Tab {
        let web = try XCTUnwrap(browser.current.webView)
        web.loadHTMLString("<html><body><p id='page'>A page</p></body></html>", baseURL: URL(string: "https://example.com/start-return-test"))
        try await eventually("the page loads") { !web.isLoading && web.url?.host == "example.com" }
        try await eventually("the tab has the page") { browser.current.url?.host == "example.com" }
        return browser.current
    }

    func testBackAfterTheLimitShowsTheStartPageAndKeepsTheTab() async throws {
        let browser = try await browser()
        let page = try await showPage(browser)
        let before = browser.tabs.count
        var m = StartReturn.now(); m.mono -= 16 * 60; m.wall -= 16 * 60
        StartReturn.noteLeft(m)
        NotificationCenter.default.post(name: UIApplication.willEnterForegroundNotification, object: nil)
        try await eventually("the start page is in front") { browser.current.isStartPage }
        XCTAssertEqual(browser.tabs.count, before + 1)
        XCTAssertTrue(browser.tabs.contains { $0 === page }, "the page's tab stays in All Tabs")
        XCTAssertEqual(page.url?.host, "example.com")
        // Again, with the start page already in front: no second empty tab.
        StartReturn.noteLeft(m)
        NotificationCenter.default.post(name: UIApplication.willEnterForegroundNotification, object: nil)
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertEqual(browser.tabs.count, before + 1)
        XCTAssertTrue(browser.current.isStartPage)
    }

    func testBackSoonKeepsThePage() async throws {
        let browser = try await browser()
        let page = try await showPage(browser)
        var m = StartReturn.now(); m.mono -= 60; m.wall -= 60
        StartReturn.noteLeft(m)
        NotificationCenter.default.post(name: UIApplication.willEnterForegroundNotification, object: nil)
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertTrue(browser.current === page)
        XCTAssertFalse(browser.current.isStartPage)
    }
}
