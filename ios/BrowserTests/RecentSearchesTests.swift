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
        XCTAssertEqual(RecentSearches.list(store: store, now: now).map(\.query), ["bikini", "tube amp repair"])
    }

    func testTheLastDayNewestFirstWithTheFiltersMatchesSortedFirst() {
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
        XCTAssertEqual(list.map(\.query), ["lingerie", "bikini shop", "second plain", "first plain"])
        XCTAssertEqual(list.map(\.matched), [true, true, false, false])
    }

    func testTheTimeIsOnTheTwelveHourClockWithTheEngine() {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "UTC")!
        let s = RecentSearch(query: "x", engine: "Google", at: date("2026-12-17T21:05:00Z"), url: "", matched: false)
        XCTAssertEqual(RecentSearches.detail(s, now: date("2026-12-17T22:00:00Z"), calendar: cal), "9:05 PM · Google")
        XCTAssertEqual(RecentSearches.detail(s, now: date("2026-12-18T07:00:00Z"), calendar: cal), "Yesterday 9:05 PM · Google")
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
}
