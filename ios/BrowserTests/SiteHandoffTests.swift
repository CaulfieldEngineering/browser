import XCTest
import WebKit
@testable import Browser

/// Instagram's and Facebook's pages open in their own apps (SiteHandoff.swift): which addresses, what happens with the
/// app on the phone and without it, signing in for other sites, no going round, one visit recorded.
@MainActor
final class SiteHandoffTests: XCTestCase {
    private var asked: [URL] = []

    override func setUp() async throws { SiteHandoff.reset(); asked = [] }
    override func tearDown() async throws { SiteHandoff.opener = nil; SiteHandoff.reset() }

    private func u(_ s: String) -> URL { URL(string: s)! }

    /// Every ask is noted; `opens` is the phone's answer.
    private func phone(opens: Bool) {
        SiteHandoff.opener = { [weak self] url, done in self?.asked.append(url); done(opens) }
    }
    private func browser() async throws -> BrowserViewController {
        for _ in 0..<150 {
            let found = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
                .flatMap(\.windows).compactMap { $0.rootViewController as? BrowserViewController }.first
            if let found, found.view.window != nil, UIApplication.shared.applicationState == .active { return found }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        throw NSError(domain: "SiteHandoffTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "the app's window never came"])
    }
    private func until(_ what: String, _ ok: () -> Bool) async throws {
        for _ in 0..<250 { if ok() { return }; try await Task.sleep(nanoseconds: 100_000_000) }
        XCTFail("never: \(what)")
    }
    private func settle() async throws { try await Task.sleep(nanoseconds: 1_500_000_000) }
    /// The tab in front on a small page of its own, at another site.
    private func page(in vc: BrowserViewController, at address: String = "https://shop.example/", _ html: String = "<title>Shop</title><p id=here>here") async throws -> WKWebView {
        let web = try XCTUnwrap(vc.current.webView)
        // A page the test before left on its way can arrive after this one is asked for: then it is asked for again.
        for _ in 0..<4 {
            web.stopLoading()
            web.loadHTMLString(html, baseURL: u(address))
            for _ in 0..<80 where web.url != u(address) || web.isLoading { try await Task.sleep(nanoseconds: 100_000_000) }
            if web.url == u(address), !web.isLoading { break }
        }
        try await until("the test page") { web.url == u(address) && !web.isLoading }
        return web
    }
    private func handedAddress(_ link: URL) -> URL? { SceneDelegate.address(handed: link) }

    // MARK: - Which addresses

    func testInstagramAndFacebookPagesBelongToTheirApps() {
        for s in ["https://instagram.com", "https://www.instagram.com/", "https://www.instagram.com/p/Cabc123/?img_index=2", "https://www.instagram.com/someone/", "https://www.instagram.com/direct/inbox/", "https://www.instagram.com/explore/"] {
            XCTAssertEqual(SiteHandoff.site(for: u(s)), .instagram, s)
        }
        for s in ["https://facebook.com", "https://www.facebook.com/", "https://m.facebook.com/somepage", "https://www.facebook.com/groups/123/posts/456/", "https://www.facebook.com/events/123", "https://fb.com/somepage", "https://www.facebook.com/marketplace/item/1/"] {
            XCTAssertEqual(SiteHandoff.site(for: u(s)), .facebook, s)
        }
    }

    func testOtherAddressesStayInTheBrowser() {
        for s in ["https://example.com/", "https://instagram.com.evil.example/", "https://notfacebook.com/", "https://www.youtube.com/watch?v=x", "https://m.youtube.com/", "https://www.reddit.com/",
                  "https://l.instagram.com/?u=https%3A%2F%2Fexample.com", "https://l.facebook.com/l.php?u=x", "https://help.instagram.com/1", "https://developers.facebook.com/docs",
                  "https://business.facebook.com/latest/home", "https://adsmanager.facebook.com/adsmanager/manage", "https://www.facebook.com/ads/library/", "https://www.messenger.com/",
                  "https://www.facebook.com/reel/123456", "ftp://www.instagram.com/"] {
            XCTAssertNil(SiteHandoff.site(for: u(s)), s)
        }
    }

    func testSignInAndSharePagesStayInTheBrowser() {
        for s in ["https://www.facebook.com/v19.0/dialog/oauth?client_id=1&redirect_uri=https%3A%2F%2Fshop.example%2F", "https://www.facebook.com/dialog/oauth?client_id=1", "https://m.facebook.com/login.php?next=x", "https://www.facebook.com/login/", "https://www.facebook.com/login/device-based/regular/login/",
                  "https://m.facebook.com/checkpoint/?next", "https://www.facebook.com/two_step_verification/authentication/", "https://www.facebook.com/privacy/consent/gdp/", "https://www.facebook.com/sharer/sharer.php?u=x", "https://www.facebook.com/plugins/page.php",
                  "https://www.instagram.com/oauth/authorize?client_id=1", "https://www.instagram.com/accounts/login/?next=x", "https://www.instagram.com/challenge/1/", "https://www.instagram.com/p/Cabc/embed/"] {
            XCTAssertTrue(SiteHandoff.isSignIn(u(s)), s)
            XCTAssertNil(SiteHandoff.site(for: u(s)), s)
        }
        // A step that follows a sign-in page by itself stays; a tapped link, and the site's own front page, do not.
        let dialog = u("https://www.facebook.com/v19.0/dialog/oauth?client_id=1")
        XCTAssertNil(SiteHandoff.site(for: u("https://www.facebook.com/some_new_step/?x=1"), from: dialog))
        XCTAssertEqual(SiteHandoff.site(for: u("https://www.facebook.com/somepage"), from: dialog, tapped: true), .facebook)
        XCTAssertEqual(SiteHandoff.site(for: u("https://www.facebook.com/"), from: dialog), .facebook)
    }

    func testTheWholeAddressArrives() throws {
        for s in ["https://www.instagram.com/p/Cabc123/?img_index=2&igsh=a%2Bb%3D%3D#c", "https://www.facebook.com/groups/1/?q=caf%C3%A9%20%26%20bar&x=1+2"] {
            let site = try XCTUnwrap(SiteHandoff.site(for: u(s)))
            let link = try XCTUnwrap(SiteHandoff.link(u(s), for: site))
            XCTAssertEqual(link.scheme, "ce" + site.rawValue, "our own app's scheme, which the native app does not have")
            XCTAssertEqual(handedAddress(link)?.absoluteString, s)
        }
    }

    // MARK: - The app is on the phone

    func testATypedAddressOpensInTheAppAndThePageStays() async throws {
        phone(opens: true)
        let vc = try await browser(), web = try await page(in: vc)
        vc.go(to: u("https://www.instagram.com/p/Handed1/"))
        try await until("the ask") { !asked.isEmpty }
        try await settle()
        XCTAssertEqual(asked.compactMap(handedAddress), [u("https://www.instagram.com/p/Handed1/")], "asked once, with the address")
        XCTAssertEqual(web.url, u("https://shop.example/"), "the page under it is as it was")
        XCTAssertEqual(vc.current.url, u("https://shop.example/"))
        // The Instagram app records the visit; the Browser records none (an address waits 5 s for its title).
        try await Task.sleep(nanoseconds: 5_000_000_000)
        let store = HistoryStore.shared
        XCTAssertFalse(store.months().flatMap { store.visits(in: $0) }.contains { $0.url.contains("/p/Handed1/") })
    }

    func testATappedLinkAndANewWindowOpenInTheApp() async throws {
        phone(opens: true)
        let vc = try await browser()
        let web = try await page(in: vc, "<title>Shop</title><a id=a href='https://www.facebook.com/somepage'>x</a>")
        let tab = vc.current
        _ = try? await web.evaluateJavaScript("document.getElementById('a').click()")
        try await until("the tapped link") { asked.count == 1 }
        _ = try? await web.evaluateJavaScript("window.open('https://www.instagram.com/someone/'); 1")
        try await until("the new window") { asked.count == 2 }
        try await settle()
        XCTAssertEqual(asked.compactMap(handedAddress), [u("https://www.facebook.com/somepage"), u("https://www.instagram.com/someone/")])
        XCTAssertTrue(vc.current === tab, "no empty tab is left in front")
        XCTAssertEqual(web.url, u("https://shop.example/"))
    }

    func testALinkFromAnotherAppLeavesNoTab() async throws {
        phone(opens: true)
        let vc = try await browser()
        _ = try await page(in: vc)
        let tab = vc.current
        vc.open(external: u("https://www.instagram.com/p/Handed2/"))
        try await until("the ask") { !asked.isEmpty }
        XCTAssertTrue(vc.current === tab)
        // Straight back from another app: opened here, not sent round again.
        vc.open(external: u("https://www.instagram.com/p/Handed2/"))
        try await settle()
        XCTAssertEqual(asked.count, 1, "no loop")
        XCTAssertFalse(vc.current === tab)
        vc.current.webView?.stopLoading()
    }

    // MARK: - The app is not on the phone, or did not open

    func testWithoutTheAppThePageOpensHereWithItsFilter() async throws {
        phone(opens: false)
        let vc = try await browser(), web = try await page(in: vc)
        let scripts = web.configuration.userContentController.userScripts.count
        vc.go(to: u("https://www.instagram.com/p/NotHere/"))
        try await until("the ask") { !asked.isEmpty }
        try await until("the page here") { web.url?.host?.hasSuffix("instagram.com") == true }
        try await settle()
        XCTAssertEqual(asked.count, 1, "asked once, whatever addresses the load goes through")
        XCTAssertTrue(vc.current.webView === web)
        XCTAssertGreaterThan(scripts, 0)
        XCTAssertEqual(web.configuration.userContentController.userScripts.count, scripts, "the same page view, with the same filter")
        XCTAssertEqual(SiteHandoff.missing, [.instagram])
        web.stopLoading()
    }

    // MARK: - Signing in for another site

    func testSigningInForAnotherSiteStaysHere() async throws {
        phone(opens: true)
        let vc = try await browser()
        let web = try await page(in: vc)
        let shop = vc.current
        _ = try? await web.evaluateJavaScript("window.w = window.open('https://www.facebook.com/v19.0/dialog/oauth?client_id=1&redirect_uri=https%3A%2F%2Fshop.example%2F'); 1")
        try await until("its own tab") { vc.current !== shop }
        try await settle()
        XCTAssertEqual(asked, [])
        XCTAssertFalse(vc.current === shop, "the sign-in window is still there")
        vc.current.webView?.stopLoading()
        _ = try? await web.evaluateJavaScript("window.w && window.w.close(); 1")
    }

    // MARK: - What is stopped stays stopped

    func testAStoppedAddressIsNotHandedOver() {
        let stopped = u("https://www.instagram.com/explore/search/keyword/?q=porn")
        if case .block = Policy.decide(request: URLRequest(url: stopped), isMainFrame: true) { XCTAssertNil(SiteHandoff.site(for: stopped)) }
        else { XCTFail("this address is stopped in the Browser") }
    }
}
