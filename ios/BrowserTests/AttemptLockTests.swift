import XCTest
import WebKit
@testable import Browser

// Trying tightens it (Filter/AttemptLock.swift, filter/shared/attempt-lock.js): the mini PC's answer, the hour never made
// earlier, the hour kept across an app restart and a reinstall (the Keychain) and while the mini PC cannot be reached,
// and a page in the app: text only in the hour (pictures stopped and hidden), the quiet line, back after.
@MainActor
final class AttemptLockTests: XCTestCase {
    private func iso(_ d: Date) -> String { ISO8601DateFormatter().string(from: d) }
    private func answer(_ j: [String: Any]) -> AttemptLock.State? { AttemptLock.parse(try! JSONSerialization.data(withJSONObject: j)) }

    func testTheAnswerIsRead() {
        let until = Date().addingTimeInterval(1800)
        let s = answer(["locked": true, "until": iso(until), "count": 0, "limit": 3, "warn": false, "dwellSec": 20])
        XCTAssertEqual(s?.until.map { Int($0.timeIntervalSince1970) }, Int(until.timeIntervalSince1970))
        XCTAssertEqual(answer(["locked": false, "count": 2, "limit": 3, "warn": true])?.warn, true)
        XCTAssertEqual(answer(["locked": false, "count": 2, "limit": 3, "warn": true])?.count, 2)
        XCTAssertNil(AttemptLock.parse(Data("{\"error\":\"not available\"}".utf8)), "an error is not an answer")
    }

    func testTheHourIsNeverMadeEarlierAndStaysWhenTheMiniPCCannotBeReached() {
        let secrets = MemorySecrets()
        let lock = AttemptLock(fetch: { $0(nil) }, secrets: secrets)
        let until = Date().addingTimeInterval(3000)
        lock.take(answer(["locked": true, "until": iso(until), "count": 0, "limit": 3, "now": iso(Date())]))
        XCTAssertTrue(lock.state.locked)
        lock.take(answer(["locked": false, "count": 0, "limit": 3]))
        XCTAssertTrue(lock.state.locked, "an answer without the hour does not end it")
        lock.take(nil)
        XCTAssertTrue(lock.state.locked, "the mini PC out of reach: the hour stays")
        lock.take(answer(["locked": true, "until": iso(until.addingTimeInterval(-600)), "count": 0, "limit": 3]))
        XCTAssertEqual(Int(lock.state.until!.timeIntervalSince1970), Int(until.timeIntervalSince1970), "never earlier")
        lock.take(answer(["locked": true, "until": iso(until.addingTimeInterval(900)), "count": 0, "limit": 3]))
        XCTAssertEqual(Int(lock.state.until!.timeIntervalSince1970), Int(until.addingTimeInterval(900).timeIntervalSince1970), "a restart moves it later")
        XCTAssertEqual(lock.json["locked"] as? Bool, true)
        XCTAssertEqual(lock.json["count"] as? Int, 0)
    }

    func testTheHourIsKeptAcrossARestartAndAReinstall() {
        let secrets = MemorySecrets() // the Keychain outlives the app's data and a reinstall
        let until = Date().addingTimeInterval(2000)
        AttemptLock(fetch: { $0(nil) }, secrets: secrets).take(answer(["locked": true, "until": iso(until), "count": 0, "limit": 3]))
        let again = AttemptLock(fetch: { $0(nil) }, secrets: secrets)
        XCTAssertTrue(again.state.locked, "a new start reads the hour back")
        again.refresh(force: true)
        let done = expectation(description: "asked")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { done.fulfill() }
        wait(for: [done], timeout: 30) // a busy build machine can be seconds late with the 0.3 s above
        XCTAssertTrue(again.state.locked, "and the mini PC out of reach keeps it")
    }

    func testTheHourEnds() {
        let secrets = MemorySecrets()
        let lock = AttemptLock(fetch: { $0(nil) }, secrets: secrets)
        var up: TimeInterval = 1000
        lock.uptime = { up }
        let server = Date()
        lock.take(answer(["locked": true, "until": iso(server.addingTimeInterval(60)), "count": 0, "limit": 3, "now": iso(server)]))
        XCTAssertTrue(lock.state.locked)
        up += 61
        lock.take(answer(["locked": false, "count": 1, "limit": 3, "now": iso(server.addingTimeInterval(61))]))
        XCTAssertFalse(lock.state.locked)
        XCTAssertEqual(lock.state.count, 1, "the meter after the hour")
        XCTAssertNil(secrets.string("attemptLockUntil"))
    }

    /// The phone's clock set forward ends nothing: time is the mini PC's plus the phone's uptime.
    func testAClockSetForwardDoesNotEndIt() {
        let secrets = MemorySecrets()
        let lock = AttemptLock(fetch: { $0(nil) }, secrets: secrets)
        var up: TimeInterval = 1000
        lock.uptime = { up }
        let server = Date()
        lock.now = { server.addingTimeInterval(7200) } // the phone's clock, two hours ahead
        lock.take(answer(["locked": true, "until": iso(server.addingTimeInterval(3600)), "count": 0, "limit": 3, "now": iso(server)]))
        XCTAssertTrue(lock.state.locked)
        lock.take(nil)
        XCTAssertTrue(lock.state.locked, "offline, with the clock ahead: still in the hour")
        up += 3601
        lock.take(nil)
        XCTAssertFalse(lock.state.locked, "an hour by uptime: over")
    }

    /// After the phone restarts (uptime went back), offline: the hour stays until the mini PC answers.
    func testAfterAPhoneRestartItStaysUntilTheMiniPCAnswers() {
        let secrets = MemorySecrets()
        var up: TimeInterval = 5000
        let server = Date()
        let first = AttemptLock(fetch: { $0(nil) }, secrets: secrets)
        first.uptime = { up }
        first.take(answer(["locked": true, "until": iso(server.addingTimeInterval(600)), "count": 0, "limit": 3, "now": iso(server)]))
        up = 30
        let again = AttemptLock(fetch: { $0(nil) }, secrets: secrets)
        again.uptime = { up }
        again.take(nil)
        XCTAssertTrue(again.state.locked, "uptime went back: not known, so it stays")
        again.take(answer(["locked": false, "count": 0, "limit": 3, "now": iso(server.addingTimeInterval(700))]))
        XCTAssertFalse(again.state.locked, "the mini PC says it is over")
    }

    func testTheRulesCompile() {
        let done = expectation(description: "compiled")
        AttemptLock.prepare { rule in XCTAssertNotNil(rule); done.fulfill() }
        wait(for: [done], timeout: 20)
    }

    func testTheScriptIsInTheApp() {
        XCTAssertNotNil(Bundle.main.url(forResource: "attempt-lock", withExtension: "js", subdirectory: "shared"))
    }

    /// A page in the app: in the hour pictures are not loaded or shown and the line says until when; after, they are back.
    func testAPageInTheHourIsTextOnly() async throws {
        let browser = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }.compactMap { $0.rootViewController as? BrowserViewController }.first)
        defer { AttemptLock.shared.resetForTests() }
        let until = Date().addingTimeInterval(1800)
        AttemptLock.shared.take(answer(["locked": true, "until": iso(until), "count": 0, "limit": 3, "dwellSec": 20]))
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 700)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        // A picture drawn here (a data address loads without a network); a background picture; words.
        let pic = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><rect width='20' height='20' fill='red'/></svg>"
        let html = "<h1 id='h'>Fuzz pedal</h1><img id='i' src=\"\(pic)\" width='200' height='100'><div id='b' style=\"width:100px;height:50px;background-image:url('\(pic)')\"></div>"
        web.loadHTMLString(html, baseURL: URL(string: "https://news.example/")!)
        let clock = until.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(Locale(identifier: "en_US")))
        var ok = false, last = "no answer"
        for n in 1...400 {
            // Should the page be gone (its process ended), it is loaded again; a page that is there and shows pictures fails.
            if n % 50 == 0, (try? await web.evaluateJavaScript("!document.getElementById('h')")) as? Bool != false { web.loadHTMLString(html, baseURL: URL(string: "https://news.example/")!) }
            let r = try? await web.evaluateJavaScript("[document.documentElement.getAttribute('data-attempt-lock'), getComputedStyle(document.getElementById('i')).visibility, getComputedStyle(document.getElementById('b')).backgroundImage, getComputedStyle(document.getElementById('h')).visibility, !!document.querySelector('[data-attempt-line]')].join('|')") as? String
            last = r ?? last
            if r == "text|hidden|none|visible|true" { ok = true; break }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        XCTAssertTrue(ok, "text only in the hour, the words kept, the line shown: \(last)")
        let text = try await web.evaluateJavaScript("(document.querySelector('[data-attempt-line]') || {getAttribute: () => ''}).getAttribute('aria-label')") as? String
        XCTAssertEqual(text?.replacingOccurrences(of: "\u{202F}", with: " "), "Text only until \(clock.replacingOccurrences(of: "\u{202F}", with: " "))")
        AttemptLock.shared.resetForTests()
        var back = false
        for _ in 0..<80 {
            let r = try? await web.evaluateJavaScript("[document.documentElement.hasAttribute('data-attempt-lock'), getComputedStyle(document.getElementById('i')).visibility].join('|')") as? String
            if r == "false|visible" { back = true; break }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        XCTAssertTrue(back, "after the hour the page is as it was")
    }
}
