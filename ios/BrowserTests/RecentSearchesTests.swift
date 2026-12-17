import XCTest
import WebKit
@testable import Browser

// The start page's recent searches, the monthly clear that is ours alone, and Google's past searches kept.
@MainActor
final class RecentSearchesTests: XCTestCase {
    private func scratch() -> URL {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("rs-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private func date(_ s: String) -> Date { ISO8601DateFormatter().date(from: s)! }

    func testSearchesAreReadFromAddresses() {
        XCTAssertEqual(RecentSearches.search(in: "https://duckduckgo.com/?q=guitar+pedals&kp=1")?.query, "guitar pedals")
        XCTAssertEqual(RecentSearches.search(in: "https://duckduckgo.com/?q=guitar+pedals&kp=1")?.engine, "DuckDuckGo")
        XCTAssertEqual(RecentSearches.search(in: "https://www.google.com/search?q=namm+2027&safe=active")?.engine, "Google")
        XCTAssertEqual(RecentSearches.search(in: "https://www.google.co.uk/search?q=fuzz")?.query, "fuzz")
        XCTAssertEqual(RecentSearches.search(in: "https://www.bing.com/search?q=delay")?.engine, "Bing")
        XCTAssertEqual(RecentSearches.search(in: "https://search.yahoo.com/search?p=reverb")?.query, "reverb")
        XCTAssertEqual(RecentSearches.search(in: "https://m.youtube.com/results?search_query=live+sound")?.engine, "YouTube")
        XCTAssertEqual(RecentSearches.search(in: "https://www.amazon.com/s?k=patch+cables")?.query, "patch cables")
        XCTAssertNil(RecentSearches.search(in: "https://www.google.com/maps"))
        XCTAssertNil(RecentSearches.search(in: "https://nytimes.com/section/arts"))
        XCTAssertNil(RecentSearches.search(in: "https://duckduckgo.com/"))
    }

    /// The browser searches DuckDuckGo: what is typed in the address bar, and searches made on duckduckgo.com itself
    /// (its own box, the html and lite pages), are what the list is made of first.
    func testDuckDuckGoSearchesFromTheAddressBarAndTheSiteAreCaptured() {
        let typed = Search.destination(for: "tube amp repair")!
        XCTAssertEqual(RecentSearches.search(in: typed.absoluteString)?.query, "tube amp repair")
        XCTAssertEqual(RecentSearches.search(in: typed.absoluteString)?.engine, "DuckDuckGo")
        XCTAssertEqual(RecentSearches.search(in: "https://duckduckgo.com/?t=h_&q=fuzz+face&ia=web")?.query, "fuzz face")
        XCTAssertEqual(RecentSearches.search(in: "https://html.duckduckgo.com/html/?q=fuzz+face&kp=1")?.engine, "DuckDuckGo")
        XCTAssertEqual(RecentSearches.search(in: "https://lite.duckduckgo.com/lite/?q=fuzz&kp=1")?.query, "fuzz")
        XCTAssertEqual(RecentSearches.search(in: "https://duckduckgo.com/?q=caf%C3%A9+near+me&kp=1")?.query, "caf\u{e9} near me")
        let store = HistoryStore(directory: scratch())
        let now = date("2026-12-17T08:00:00Z")
        // A search the browser stops (the filter's words) is still a visit, marked not opened, and still listed.
        store.append(Visit(at: date("2026-12-17T07:00:00Z"), url: Search.destination(for: "tube amp repair")!.absoluteString))
        store.append(Visit(at: date("2026-12-17T07:10:00Z"), url: Search.destination(for: "bikini")!.absoluteString, failed: true))
        XCTAssertEqual(RecentSearches.list(store: store, now: now).map(\.query), ["tube amp repair", "bikini"])
    }

    func testTheLastDayNewestFirstWithTheFiltersMatchesLast() {
        let store = HistoryStore(directory: scratch())
        let now = date("2026-12-17T08:00:00Z")
        store.append(Visit(at: date("2026-12-16T06:00:00Z"), url: "https://duckduckgo.com/?q=too+old&kp=1"))
        store.append(Visit(at: date("2026-12-16T09:00:00Z"), url: "https://duckduckgo.com/?q=first+plain&kp=1"))
        store.append(Visit(at: date("2026-12-16T10:00:00Z"), url: "https://duckduckgo.com/?q=bikini+shop&kp=1", failed: true))
        store.append(Visit(at: date("2026-12-16T20:00:00Z"), url: "https://www.google.com/search?q=second+plain"))
        store.append(Visit(at: date("2026-12-16T20:00:30Z"), url: "https://www.google.com/search?q=second+plain&safe=active"))
        store.append(Visit(at: date("2026-12-17T07:00:00Z"), url: "https://www.google.com/search?q=lingerie"))
        store.append(Visit(at: date("2026-12-17T07:30:00Z"), url: "https://example.com/page"))
        let list = RecentSearches.list(store: store, now: now)
        XCTAssertEqual(list.map(\.query), ["second plain", "first plain", "lingerie", "bikini shop"])
        XCTAssertEqual(list.map(\.matched), [false, false, true, true])
    }

    func testTheSameWordsAreOneRowAtTheLatestTimeOnAnyEngine() {
        let store = HistoryStore(directory: scratch())
        let now = date("2026-12-17T08:00:00Z")
        store.append(Visit(at: date("2026-12-16T12:00:00Z"), url: "https://duckduckgo.com/?q=Fuzz+Pedal&kp=1"))
        store.append(Visit(at: date("2026-12-16T18:00:00Z"), url: "https://duckduckgo.com/?q=reverb&kp=1"))
        store.append(Visit(at: date("2026-12-17T07:00:00Z"), url: "https://duckduckgo.com/?q=fuzz+pedal&kp=1"))
        store.append(Visit(at: date("2026-12-17T07:05:00Z"), url: "https://www.google.com/search?q=fuzz++pedal"))
        let list = RecentSearches.list(store: store, now: now)
        XCTAssertEqual(list.map { $0.query.lowercased() }, ["fuzz  pedal", "reverb"])
        XCTAssertEqual(list[0].at, date("2026-12-17T07:05:00Z"))
    }

    /// The mini PC's list (both devices) merged with this phone's own: the same words once at the latest time, its
    /// marks sorted last, nothing older than its clear, and the phone's own at once when the mini PC has not got them.
    func testTheLaptopsSearchesAndTheMiniPCsMarksAreMerged() {
        let store = HistoryStore(directory: scratch())
        let now = date("2026-12-17T08:00:00Z")
        store.append(Visit(at: date("2026-12-17T07:50:00Z"), url: "https://duckduckgo.com/?q=just+typed&kp=1"))
        store.append(Visit(at: date("2026-12-17T06:00:00Z"), url: "https://duckduckgo.com/?q=Shared+Words&kp=1"))
        store.append(Visit(at: date("2026-12-17T03:00:00Z"), url: "https://duckduckgo.com/?q=before+the+clear&kp=1"))
        let remote = RemoteSearches(fetch: { $0(nil) })
        remote.set([
            .init(query: "laptop search", at: date("2026-12-17T07:40:00Z"), matched: false, site: false),
            .init(query: "shared words", at: date("2026-12-17T07:30:00Z"), matched: false, site: false),
            .init(query: "jessica example", at: date("2026-12-17T07:45:00Z"), matched: true, site: false),
            .init(query: "stopped.example", at: date("2026-12-17T07:20:00Z"), matched: false, site: true),
            .init(query: "too old", at: date("2026-12-15T07:20:00Z"), matched: false, site: false),
        ], since: date("2026-12-17T04:00:00Z"))
        let list = RecentSearches.list(store: store, now: now, remote: remote)
        XCTAssertEqual(list.map(\.query), ["just typed", "laptop search", "shared words", "stopped.example", "jessica example"])
        XCTAssertEqual(list.map(\.matched), [false, false, false, false, true])
        XCTAssertEqual(list[2].at, date("2026-12-17T07:30:00Z"))
        XCTAssertTrue(list[3].site)
        XCTAssertEqual(list[1].url, Search.destination(for: "laptop search")!.absoluteString)
    }

    /// A page that was stopped is a row: its site, plainly. A page that failed for want of a connection is not.
    func testAStoppedPageIsARowOfItsSiteAndAFailedOneIsNot() {
        let store = HistoryStore(directory: scratch())
        let now = date("2026-12-17T08:00:00Z")
        var stopped = Visit(at: date("2026-12-17T07:00:00Z"), url: "https://www.stopped.example/some/page?x=1", failed: true)
        stopped.blocked = true
        store.append(stopped)
        store.append(Visit(at: date("2026-12-17T07:10:00Z"), url: "https://offline.example/", failed: true))
        store.append(Visit(at: date("2026-12-17T07:20:00Z"), url: "https://opened.example/"))
        let list = RecentSearches.list(store: store, now: now)
        XCTAssertEqual(list.map(\.query), ["stopped.example"])
        XCTAssertTrue(list[0].site)
    }

    func testTheMiniPCsAnswerIsRead() {
        let json = #"{"searches":[{"query":"a b","at":"2026-12-17T07:00:00.000Z","matched":true},{"query":"x.example","at":"2026-12-17T06:00:00Z","matched":false,"site":true},{"query":""}],"since":"2026-12-17T00:00:00.000Z"}"#
        let got = RemoteSearches.parse(Data(json.utf8))
        XCTAssertEqual(got?.rows.count, 2)
        XCTAssertEqual(got?.rows[0].matched, true)
        XCTAssertEqual(got?.rows[1].site, true)
        XCTAssertEqual(got?.since, date("2026-12-17T00:00:00Z"))
        XCTAssertNil(RemoteSearches.parse(Data("nope".utf8)))
    }

    func testTheListNeverScrollsAndTheMatchesAreAlwaysTheLastRowsShown() {
        let h = StartView.top + 8 + StartView.rowHeight * 10 + 5
        XCTAssertEqual(StartView.plan(ordinary: 3, matched: 2, height: h).ordinary, 3)
        XCTAssertEqual(StartView.plan(ordinary: 30, matched: 2, height: h).ordinary, 8)
        XCTAssertEqual(StartView.plan(ordinary: 30, matched: 2, height: h).matched, 2)
        XCTAssertEqual(StartView.plan(ordinary: 30, matched: 10, height: h).ordinary, 0)
        let many = StartView.plan(ordinary: 30, matched: 14, height: h)
        XCTAssertEqual(many.ordinary, 0)
        XCTAssertEqual(many.matched, 14)
        XCTAssertLessThanOrEqual(CGFloat(14) * many.row, h - StartView.top)
    }

    /// The page drawn on an iPhone-sized screen from harmless sample searches, light and dark, kept with the run's
    /// results to look at; every row inside the screen, the matches last, no gap.
    func testTheStartPageDrawnWithSampleSearches() throws {
        let store = HistoryStore(directory: scratch())
        let now = date("2026-12-17T20:00:00Z")
        let words = ["fuzz pedal schematic", "namm 2027 hotels", "tube amp bias", "live sound mixing", "fuzz pedal schematic",
                     "guitar string gauge", "reverb tank", "patch cable", "pedalboard power", "studio monitors", "xlr pinout",
                     "delay time calculator", "bass di box", "capo", "tuner app"]
        for (i, w) in words.enumerated() {
            store.append(Visit(at: now.addingTimeInterval(TimeInterval(-600 * (i + 1))), url: Search.destination(for: w)!.absoluteString))
        }
        store.append(Visit(at: now.addingTimeInterval(-300), url: Search.destination(for: "bikini shop")!.absoluteString, failed: true))
        store.append(Visit(at: now.addingTimeInterval(-9000), url: "https://www.google.com/search?q=lingerie"))
        for style in [UIUserInterfaceStyle.light, .dark] {
            let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 640))
            window.overrideUserInterfaceStyle = style
            let page = StartView(store: store, now: { now }, remote: nil)
            page.overrideUserInterfaceStyle = style
            page.frame = window.bounds
            window.addSubview(page)
            window.isHidden = false
            page.setNeedsLayout()
            page.layoutIfNeeded()
            let rows = page.list.arrangedSubviews
            XCTAssertGreaterThan(rows.count, 2)
            for r in rows { XCTAssertLessThanOrEqual(r.convert(r.bounds, to: page).maxY, page.bounds.maxY + 0.5) }
            let labels = rows.map { $0.accessibilityLabel ?? "" }
            XCTAssertTrue(labels[labels.count - 2].hasPrefix("bikini shop"))
            XCTAssertTrue(labels[labels.count - 1].hasPrefix("lingerie"))
            XCTAssertEqual(labels.filter { $0.hasPrefix("fuzz pedal schematic") }.count, 1)
            let image = UIGraphicsImageRenderer(bounds: page.bounds).image { _ in page.drawHierarchy(in: page.bounds, afterScreenUpdates: true) }
            let shot = XCTAttachment(image: image)
            shot.name = "start-page-\(style == .dark ? "dark" : "light")"
            shot.lifetime = .keepAlways
            add(shot)
        }
    }

    func testTheTimeIsOnTheTwelveHourClockWithNothingElse() {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "UTC")!
        let s = RecentSearch(query: "x", engine: "Google", at: date("2026-12-17T21:05:00Z"), url: "", matched: false)
        XCTAssertEqual(RecentSearches.detail(s, now: date("2026-12-17T22:00:00Z"), calendar: cal), "9:05 PM")
        XCTAssertEqual(RecentSearches.detail(s, now: date("2026-12-18T07:00:00Z"), calendar: cal), "Yesterday 9:05 PM")
    }

    func testTheMonthlyClearIsOnceAMonthKeepsTheLastDayAndNeverOnItsFirstRun() {
        let store = HistoryStore(directory: scratch())
        let defaults = UserDefaults(suiteName: "rs-\(UUID().uuidString)")!
        store.append(Visit(at: date("2026-11-20T12:00:00Z"), url: "https://a.example/"))
        store.append(Visit(at: date("2026-12-10T12:00:00Z"), url: "https://b.example/"))
        store.append(Visit(at: date("2026-12-31T22:00:00Z"), url: "https://c.example/"))
        // The update's first run notes the month and clears nothing.
        XCTAssertFalse(store.monthlyClear(now: date("2026-12-17T12:00:00Z"), defaults: defaults))
        XCTAssertFalse(store.monthlyClear(now: date("2026-12-20T12:00:00Z"), defaults: defaults))
        XCTAssertEqual(store.months(), ["2026-12", "2026-11"])
        // The 1st: earlier months go, but not the last 24 hours.
        store.append(Visit(at: date("2027-01-01T18:00:00Z"), url: "https://d.example/"))
        XCTAssertTrue(store.monthlyClear(now: date("2027-01-01T20:00:00Z"), defaults: defaults))
        XCTAssertEqual(store.months(), ["2027-01", "2026-12"])
        XCTAssertEqual(store.visits(in: "2026-12").map(\.url), ["https://c.example/"])
        // Once only.
        XCTAssertFalse(store.monthlyClear(now: date("2027-01-15T02:00:00Z"), defaults: defaults))
        XCTAssertEqual(store.visits(in: "2027-01").count, 1)
    }

    func testTheExtraClearOfDecember17IsOnceAndOnlyBeforeItsMark() {
        let store = HistoryStore(directory: scratch())
        let defaults = UserDefaults(suiteName: "xc-\(UUID().uuidString)")!
        store.append(Visit(at: date("2026-11-30T12:00:00Z"), url: "https://a.example/"))
        store.append(Visit(at: date("2026-12-17T19:00:00Z"), url: "https://b.example/"))
        store.append(Visit(at: date("2026-12-17T19:40:00Z"), url: "https://c.example/"))
        XCTAssertTrue(store.extraClearOnce(defaults: defaults))
        XCTAssertEqual(store.months(), ["2026-12"])
        XCTAssertEqual(store.visits(in: "2026-12").map(\.url), ["https://c.example/"])
        // Never again, whatever is there.
        store.append(Visit(at: date("2026-12-17T18:00:00Z"), url: "https://d.example/"))
        XCTAssertFalse(store.extraClearOnce(defaults: defaults))
        XCTAssertEqual(store.visits(in: "2026-12").count, 2)
    }

    func testGooglesPastSearchesCannotBeDeletedHere() {
        let blocked: (String) -> Bool = { address in
            Policy.decide(request: URLRequest(url: URL(string: address)!), isMainFrame: true) == .block(title: GoogleHistory.title, reason: GoogleHistory.reason)
        }
        for address in [
            "https://myactivity.google.com/myactivity",
            "https://myactivity.google.com/product/search",
            "https://history.google.com/history/",
            "https://myaccount.google.com/activitycontrols",
            "https://myaccount.google.com/u/0/activitycontrols/search",
            "https://www.google.com/complete/deleteitems?client=gws-wiz&delq=x&deltok=y",
            "https://www.google.co.uk/complete/search?client=mobile-gws-wiz&delq=x",
        ] { XCTAssertTrue(blocked(address), address) }
        for address in [
            "https://myaccount.google.com/",
            "https://www.google.com/search?q=cats&safe=active",
            "https://www.google.com/complete/search?q=ca&client=gws-wiz",
            "https://mail.google.com/mail/u/0/",
        ] { XCTAssertFalse(blocked(address), address) }
    }

    func testTheGoogleNetworkRulesCompile() async {
        let rule: WKContentRuleList? = await withCheckedContinuation { done in GoogleHistory.prepare { done.resume(returning: $0) } }
        XCTAssertNotNil(rule, "the Google history rules compile")
    }

    /// The adversarial pass (2026-12-17): a look-alike spelling (an invisible character, a full-width letter) is the
    /// same row as the plain one.
    func testALookAlikeSpellingIsTheSameRow() {
        XCTAssertEqual(RecentSearches.key("harm\u{200B}less  Look alike", site: false), "harmless look alike")
        XCTAssertEqual(RecentSearches.key("\u{FF48}armless look alike", site: false), "harmless look alike")
        XCTAssertEqual(RecentSearches.fold("ｐlain"), "plain")
    }

    /// Typed anywhere (typed.js), an address on any site, numbers for letters, and the count of repeats (2026-12-17).
    func testTypedWordsAddressWordsLeetspeakAndCounts() {
        let store = HistoryStore(directory: scratch())
        let typed = TypedSearches(defaults: UserDefaults(suiteName: "typed-\(UUID().uuidString)")!)
        let now = Date()
        typed.add("chastity probe one", at: now.addingTimeInterval(-60))
        store.append(Visit(at: now.addingTimeInterval(-120), url: "https://shop.example/item/foot-worship-probe-two"))
        store.append(Visit(at: now.addingTimeInterval(-180), url: "https://shop.example/item/garden-hose"))
        store.append(Visit(at: now.addingTimeInterval(-240), url: "https://www.google.com/search?q=b1k1n1+probe"))
        store.append(Visit(at: now.addingTimeInterval(-600), url: "https://www.google.com/search?q=tube+amp"))
        store.append(Visit(at: now.addingTimeInterval(-900), url: "https://www.bing.com/search?q=tube+amp"))
        let list = RecentSearches.list(store: store, now: now, remote: nil, typed: typed)
        let matched = list.filter(\.matched).map(\.query)
        XCTAssertTrue(matched.contains("chastity probe one"), "\(matched)")
        XCTAssertTrue(matched.contains("foot worship probe two"), "\(matched)")
        XCTAssertTrue(matched.contains("b1k1n1 probe"), "\(matched)")
        XCTAssertFalse(list.contains { $0.query.contains("garden") })
        let amp = list.first { $0.query == "tube amp" }
        XCTAssertEqual(amp?.count, 2)
        XCTAssertTrue(RecentSearches.detail(amp!, now: now).hasPrefix("\u{00D7}2 \u{00B7} "))
    }
}
