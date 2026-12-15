import XCTest
import WebKit
@testable import Browser

/// SafeSearch that cannot be got around (SafeSearch.swift), and the guard on every page (web-guard.js) in the app's own
/// web view.
@MainActor
final class SafeSearchTests: XCTestCase {
    private func url(_ s: String) -> URL { URL(string: s)! }
    private func enforced(_ s: String) -> String? { SafeSearch.enforce(url(s))?.absoluteString }
    private func decide(_ s: String, main: Bool = true) -> Decision { Policy.decide(request: URLRequest(url: url(s)), isMainFrame: main) }
    private func isBlocked(_ s: String) -> Bool { if case .block = decide(s) { return true }; return false }

    /// The routes around SafeSearch, each written back into the address.
    func testSafeSearchIsWrittenIntoEveryEnginesAddress() throws {
        // Google typed straight in, any country, &safe=off, the home page, the mobile host
        XCTAssertEqual(enforced("https://www.google.com/search?q=pedals"), "https://www.google.com/search?q=pedals&safe=active")
        XCTAssertEqual(enforced("https://www.google.com/search?q=pedals&safe=off"), "https://www.google.com/search?q=pedals&safe=active")
        XCTAssertEqual(enforced("https://www.google.co.uk/search?safe=images&q=x"), "https://www.google.co.uk/search?q=x&safe=active")
        XCTAssertEqual(enforced("https://google.de/search?q=x&safe=active&safe=off"), "https://google.de/search?q=x&safe=active")
        XCTAssertNotNil(enforced("https://www.google.com/"))
        XCTAssertNotNil(enforced("https://m.google.com/search?q=x"))
        XCTAssertEqual(enforced("https://ipv4.google.com/search?q=x"), "https://ipv4.google.com/search?q=x&safe=active")
        XCTAssertEqual(enforced("https://encrypted.google.com/search?q=x&safe=off"), "https://encrypted.google.com/search?q=x&safe=active")
        XCTAssertNil(enforced("https://www.google.com/search?q=x&safe=active"), "already safe: loaded as it is (no loop)")
        XCTAssertNil(enforced("https://mail.google.com/mail/u/0/"), "not a search page")
        XCTAssertNil(enforced("https://www.google.com/maps/place/x"), "Maps is not search")
        XCTAssertNil(enforced("https://storage.googleapis.com/x.png"))
        // Bing, DuckDuckGo (kp=-2, the html and lite pages, a bang's landing page), Brave
        XCTAssertEqual(enforced("https://www.bing.com/search?q=x&adlt=off"), "https://www.bing.com/search?q=x&adlt=strict")
        XCTAssertEqual(enforced("https://cn.bing.com/search?q=x"), "https://cn.bing.com/search?q=x&adlt=strict")
        XCTAssertEqual(enforced("https://duckduckgo.com/?q=x&kp=-2"), "https://duckduckgo.com/?q=x&kp=1")
        XCTAssertEqual(enforced("https://html.duckduckgo.com/html/?q=x"), "https://html.duckduckgo.com/html/?q=x&kp=1")
        XCTAssertEqual(enforced("https://lite.duckduckgo.com/lite/?q=x&kp=-1"), "https://lite.duckduckgo.com/lite/?q=x&kp=1")
        XCTAssertNil(enforced("https://duckduckgo.com/?q=x&kp=1"))
        XCTAssertEqual(enforced("https://search.brave.com/search?q=x&safesearch=off"), "https://search.brave.com/search?q=x&safesearch=strict")
        // The address bar's own search is already safe
        XCTAssertNil(SafeSearch.enforce(try XCTUnwrap(Search.searchURL(for: "fuzz pedal"))))
        // A search form sent as a POST, whose words cannot be read, goes no further
        var post = URLRequest(url: url("https://html.duckduckgo.com/html/")); post.httpMethod = "POST"
        XCTAssertTrue(SafeSearch.isUnsafeForm(post))
        if case .block = Policy.decide(request: post, isMainFrame: true) {} else { XCTFail("a POST search must not load") }
    }

    func testEnginesWithoutEnforceableSafeSearchAndOtherRoutesDoNotOpen() {
        // Every engine and site on the private lists: SiteListsTests.swift.
        // Google's verticals beyond web and news; AI Mode; shopping
        for s in ["https://www.google.com/search?q=x&udm=28", "https://www.google.com/search?q=x&udm=50", "https://www.google.com/search?q=x&tbm=shop",
                  "https://www.google.com/search?q=x&udm=36", "https://www.google.com/search?q=x&udm=2", "https://www.google.com/search?q=x&udm=7"] {
            XCTAssertTrue(isBlocked(s), "\(s): not web search")
        }
        XCTAssertEqual(decide("https://www.google.com/search?q=x&udm=14&safe=active"), .allow, "web search")
        XCTAssertEqual(decide("https://www.google.com/search?q=x&tbm=nws&safe=active"), .allow, "news")
        // Copies of pages by their address, proxies by their name, Bing's picture maker
        for s in ["https://www.google.com/amp/s/example.com/", "https://my-unblocker.net/", "https://www.fastproxy-example.com/",
                  "https://www.bing.com/images/create"] {
            XCTAssertTrue(isBlocked(s), "\(s) must not open")
        }
        // Ordinary sites, Claude, ChatGPT, YouTube, a shop's embedded player
        for s in ["https://www.youtube.com/watch?v=x", "https://m.youtube.com/", "https://player.vimeo.com/video/1", "https://claude.ai/new",
                  "https://chatgpt.com/", "https://en.wikipedia.org/wiki/Fuzz", "https://github.com/", "https://www.sweetwater.com/",
                  "https://www.nytimes.com/", "https://www.google.com/maps", "https://mail.google.com/", "https://www.ford.com/escort",
                  "https://www.w3schools.com/css/", "https://cdn.jsdelivr.net/npm/x"] {
            XCTAssertEqual(decide(s), .allow, "\(s) is ordinary")
        }
    }

    func testTheNetworkRulesCompile() async {
        let rule: WKContentRuleList? = await withCheckedContinuation { done in SafeSearch.prepare { done.resume(returning: $0) } }
        XCTAssertNotNil(rule, "the SafeSearch request rules compile")
    }

    /// Through the app's own web view and navigation delegate, on the live site: a Google search typed with SafeSearch
    /// off lands with SafeSearch on.
    func testGoogleWithSafeSearchOffLandsWithItOn() async throws {
        let browser = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }.compactMap { $0.rootViewController as? BrowserViewController }.first)
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 700)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        web.load(URLRequest(url: URL(string: "https://www.google.com/search?q=guitar+pedal&safe=off")!))
        var last = ""
        for _ in 0..<30 {
            try await Task.sleep(nanoseconds: 500_000_000)
            last = (try? await web.evaluateJavaScript("location.href") as? String) ?? ""
            XCTAssertFalse(last.contains("safe=off"), "the page with SafeSearch off loaded")
            if last.contains("safe=active") { break }
        }
        XCTAssertTrue(last.contains("safe=active") || last.contains("consent.google") || last.contains("sorry"), "landed at \(last)")
    }

    /// The guard on every page, in the app's web view: an adult paragraph is blanked, a picture is invisible until
    /// judged, an ordinary paragraph stays.
    func testTheGuardRunsOnOrdinaryPagesInTheApp() async throws {
        let browser = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }.compactMap { $0.rootViewController as? BrowserViewController }.first)
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 700)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        let html = """
        <html><head><title>Pedal news</title></head><body>
        <p id="plain">A wire stripper and a soldering iron.</p><p id="adult">Some people searched for porn here.</p>
        <img id="pic" src="https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/Example.jpg/320px-Example.jpg" width="320" height="240">
        </body></html>
        """
        web.loadHTMLString(html, baseURL: URL(string: "https://news.example.com/")!)
        var state: [String: Any] = [:]
        for _ in 0..<40 {
            try await Task.sleep(nanoseconds: 250_000_000)
            state = (try? await web.evaluateJavaScript("({ adult: document.getElementById('adult')?.hasAttribute('data-wg-text') || false, plain: document.getElementById('plain')?.hasAttribute('data-wg-text') || false, picHidden: (() => { const e = document.getElementById('pic'); if (!e) return null; const cs = getComputedStyle(e); return e.hasAttribute('data-wg-ok') ? 'judged' : (cs.visibility === 'hidden' ? 'held' : 'SHOWN') })() })") as? [String: Any]) ?? [:]
            if state["adult"] as? Bool == true { break }
        }
        XCTAssertEqual(state["adult"] as? Bool, true, "the adult paragraph is blanked")
        XCTAssertEqual(state["plain"] as? Bool, false, "an ordinary paragraph stays")
        XCTAssertNotEqual(state["picHidden"] as? String, "SHOWN", "a picture is never shown unjudged")
        let seen = try? await web.evaluateJavaScript("typeof window.__webGuard") as? String
        XCTAssertEqual(seen, "undefined", "the page cannot see the guard")
    }
}
