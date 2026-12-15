import XCTest
import WebKit
import JavaScriptCore
@testable import Browser

/// The private site lists (SiteLists.swift, scripts/site-lists.mjs). This repo and its build logs are public: a failure
/// here gives a list and a position, never a name.
@MainActor
final class SiteListsTests: XCTestCase {
    override func setUp() async throws { await ColdStart.waitOut(classifier: true) }

    private static let closed = ["otherEngines", "aiSites", "copySites", "copyWhole", "playgrounds", "pictureSites", "videoSites"]

    private func blocks(_ address: String) -> Bool {
        guard let url = URL(string: address) else { return false }
        if case .block = Policy.decide(request: URLRequest(url: url), isMainFrame: true) { return true }
        return false
    }

    func testEverySiteOnEveryListStaysClosed() {
        for name in Self.closed {
            let list = SiteLists.hosts(name)
            for (i, site) in list.enumerated() {
                let page = site.contains("/") ? site + "/x" : site + "/x?y=1"
                XCTAssertTrue(blocks("https://\(page)"), "\(name) \(i)")
                XCTAssertTrue(blocks("http://www.\(page)"), "\(name) \(i), a subdomain")
            }
        }
    }

    func testEverySiteNameIsNoSearch() {
        XCTAssertFalse(SiteLists.shared.searchWords.isEmpty)
        for (i, word) in SiteLists.shared.searchWords.enumerated() {
            let words = word.replacingOccurrences(of: " ", with: "+")
            XCTAssertTrue(blocks("https://duckduckgo.com/?q=\(words)&kp=1"), "search word \(i)")
        }
    }

    /// The script handed to the page guard carries every name of every kind.
    func testTheGuardsScriptCarriesEveryName() throws {
        let js = try XCTUnwrap(JSContext())
        js.evaluateScript(SiteLists.pageScript)
        for key in ["riskyPage", "pageTerms", "textTerms", "hostWords"] {
            let count = try XCTUnwrap(SiteLists.shared.web[key]?.count, key)
            XCTAssertGreaterThan(count, 0, key)
            XCTAssertEqual(js.evaluateScript("IGFilterSiteNames.\(key).length")?.toInt32(), Int32(count), key)
        }
    }

    /// The page guard has the names, blanks a paragraph with one, and the page itself cannot read them.
    func testThePageGuardHasTheNames() async throws {
        let browser = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }.compactMap { $0.rootViewController as? BrowserViewController }.first)
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 700)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        let name = try XCTUnwrap(SiteLists.shared.web["textTerms"]?.first)
        web.loadHTMLString("<html><head><title>Pedal news</title></head><body><p id=\"plain\">A soldering iron.</p><p id=\"named\">Read it on \(name) today.</p></body></html>",
                           baseURL: URL(string: "https://news.example.com/")!)
        var blanked = false
        for _ in 0..<60 where !blanked {
            try await Task.sleep(nanoseconds: 250_000_000)
            blanked = (try? await web.evaluateJavaScript("document.getElementById('named')?.hasAttribute('data-wg-text') || false") as? Bool) ?? false
        }
        XCTAssertTrue(blanked, "a paragraph with a site's name is blanked")
        let plain = try await web.evaluateJavaScript("document.getElementById('plain').hasAttribute('data-wg-text')") as? Bool
        XCTAssertEqual(plain, false, "an ordinary paragraph stays")
        let seen = try await web.evaluateJavaScript("typeof globalThis.IGFilterSiteNames") as? String
        XCTAssertEqual(seen, "undefined", "the page cannot read the names")
    }
}
