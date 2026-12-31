import XCTest
import WebKit
@testable import Facebook

/// The Facebook app: facebook.com only, home is Notifications, ads and suggestions gone. These fixture pages are shaped
/// like Facebook's; they prove the app's rules, not that Facebook's live site matches.
@MainActor
final class FacebookAppTests: XCTestCase {
    /// An address handed over by the Browser opens in the app's one page.
    func testAnAddressFromTheBrowserOpensInTheOnePage() async throws {
        let window = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }.first { $0.rootViewController is BrowserViewController })
        let vc = window.rootViewController as! BrowserViewController
        let web = try XCTUnwrap(vc.current.webView), tab = vc.current
        let link = try XCTUnwrap(URL(string: "cefacebook://open?url=" + "https://www.facebook.com/somepage".addingPercentEncoding(withAllowedCharacters: .alphanumerics)!))
        let address = try XCTUnwrap(SceneDelegate.address(handed: link))
        XCTAssertEqual(address.absoluteString, "https://www.facebook.com/somepage")
        XCTAssertNil(SiteHandoff.site(for: address), "this app hands nothing over")
        vc.open(external: address)
        XCTAssertEqual(web.url, address)
        XCTAssertTrue(vc.current === tab && vc.current.webView === web, "no second page")
        web.stopLoading()
        for _ in 0..<50 where web.isLoading { try await Task.sleep(nanoseconds: 100_000_000); web.stopLoading() }
    }


    /// The app's own first load (instagram.com or facebook.com at launch) can land after a test's page and replace it
    /// (main run 64: the first test saw "/" and no fixture). Stop it and wait until the web view is idle.
    private func idle(_ web: WKWebView) async throws {
        web.stopLoading()
        for _ in 0..<50 where web.isLoading { try await Task.sleep(nanoseconds: 100_000_000); web.stopLoading() }
    }
    private func app() throws -> BrowserViewController {
        try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
            .compactMap { $0.rootViewController as? BrowserViewController }.first)
    }

    private func page(in vc: BrowserViewController) throws -> WKWebView {
        func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
        return try XCTUnwrap(all(vc.view).compactMap { $0 as? WKWebView }.max { $0.bounds.width * $0.bounds.height < $1.bounds.width * $1.bounds.height })
    }

    func testItIsTheFacebookApp() {
        XCTAssertTrue(Flavor.isFacebook && Flavor.isSiteApp && !Flavor.isInstagram)
        XCTAssertEqual(Flavor.name, "Facebook")
        XCTAssertEqual(Flavor.feedApp, "facebook", "it reports to the phone feed as its own app")
        XCTAssertEqual(Flavor.installPage, "https://caulfieldengineering.github.io/browser-install/facebook/")
        XCTAssertEqual(Flavor.home.absoluteString, "https://m.facebook.com/notifications/", "it opens on Notifications, not the News Feed")
    }

    func testFacebookOnlyAndNoNativeApp() {
        let decide = { (s: String) in Policy.decide(request: URLRequest(url: URL(string: s)!), isMainFrame: true) }
        for s in ["https://m.facebook.com/groups/1/", "https://www.facebook.com/marketplace/", "https://www.messenger.com/t/1", "https://fb.me/abc", "https://accountscenter.facebook.com/"] {
            XCTAssertEqual(decide(s), .allow, s)
        }
        if case .block = decide("https://www.instagram.com/") {} else { XCTFail("other sites stay out") }
        if case .block = decide("https://example.com/") {} else { XCTFail("other sites stay out") }
        XCTAssertEqual(decide("fb://profile/1"), .ignore, "the native Facebook app is not opened")
        XCTAssertEqual(decide("https://apps.apple.com/app/facebook/id284882215"), .ignore)
    }

    func testTheNewsFeedGoesToNotifications() {
        let r = { (s: String) in Flavor.rewrite(URL(string: s)!)?.absoluteString }
        XCTAssertEqual(r("https://m.facebook.com/"), "https://m.facebook.com/notifications/")
        XCTAssertEqual(r("https://www.facebook.com/home.php"), "https://www.facebook.com/notifications/")
        XCTAssertNil(r("https://m.facebook.com/groups/1/"))
        XCTAssertNil(r("https://m.facebook.com/notifications/"))
    }

    /// As Instagram's Reels tab and Explore went: the Video and Reels tabs are feeds Facebook chooses, so
    /// they go to Notifications too. So does every reel, named or shared; a video
    /// that is not a reel still opens.
    func testTheVideoAndReelsTabsGoToNotifications() {
        let r = { (s: String) in Flavor.rewrite(URL(string: s)!)?.absoluteString }
        for s in ["https://m.facebook.com/watch/", "https://www.facebook.com/watch", "https://m.facebook.com/reel/", "https://m.facebook.com/reel/?s=tab",
                  "https://www.facebook.com/reels/", "https://m.facebook.com/watch/latest/", "https://m.facebook.com/video/",
                  "https://m.facebook.com/reel/1234567890/", "https://www.facebook.com/watch/?v=1234567890", "https://m.facebook.com/watch/somepage/",
                  "https://m.facebook.com/reel/1120422450947034/?referral_source=fb_shorts_tab&surface_type=tab",
                  "https://www.facebook.com/share/r/abc123/", "https://m.facebook.com/someone/reels/", "https://m.facebook.com/search/reels/?q=x"] {
            XCTAssertEqual(r(s), "https://\(URL(string: s)!.host!)/notifications/", s)
        }
        for s in ["https://m.facebook.com/someone/videos/123/", "https://m.facebook.com/friends/",
                  "https://m.facebook.com/marketplace/", "https://m.facebook.com/messages/"] {
            XCTAssertNil(r(s), s)
        }
    }

    /// The filter's files for Facebook are in the app, and the second picture host is one the app may fetch to judge.
    func testTheFilterJudgesFacebooksPictureHosts() {
        for name in ["filter-config", "rules", "bridge-ios", "ig-filter", "fb-tidy", "classifier", "clip", "clip-worker"] {
            XCTAssertNotNil(Bundle.main.url(forResource: name, withExtension: "js", subdirectory: "shared"), "\(name).js")
        }
        XCTAssertTrue(InstagramFilter.isMediaHost(URL(string: "https://scontent.xx.fbcdn.net/x.jpg")!))
        XCTAssertTrue(InstagramFilter.isMediaHost(URL(string: "https://lookaside.fbsbx.com/x.jpg")!))
        XCTAssertFalse(InstagramFilter.isMediaHost(URL(string: "https://media.tenor.com/x.gif")!))
        XCTAssertFalse(InstagramFilter.isMediaHost(URL(string: "https://fbsbx.com.evil.example/x.jpg")!))
    }

    /// In the app's own web view: a post whose words carry a suggestive or revealing-clothing term goes, a post whose
    /// author's name carries an adult term goes, and a picture from outside Facebook's own picture hosts, which cannot
    /// be judged on the phone, is not shown while its post stays.
    func testWordsNamesAndOutsidePicturesInTheApp() async throws {
        let vc = try app()
        let web = try page(in: vc)
        let html = """
        <div role="main"><div role="feed">
          <div role="article" id="friend"><h4><a href="/a">A friend</a></h4><span dir="auto">New pedal board</span></div>
          <div role="article" id="words"><h4><a href="/b">Gym page</a></h4><span dir="auto">Leg day #gymgirl</span></div>
          <div role="article" id="name"><h4><a href="/c">Kate | OnlyFans</a></h4><span dir="auto">Good morning</span></div>
          <div role="article" id="gif"><h4><a href="/d">Friend Two</a></h4><span dir="auto">lol</span><img id="gifimg" src="https://media.tenor.com/abc/tenor.gif" style="width:300px;height:200px"></div>
        </div></div>
        """
        try await idle(web)
        web.loadHTMLString(html, baseURL: URL(string: "https://m.facebook.com/groups/pedals/")!)
        let js = "['friend','words','name','gif'].map(i => i + ':' + (getComputedStyle(document.getElementById(i)).display === 'none' ? 'gone' : 'shown')).join(' ') + '|' + getComputedStyle(document.getElementById('gifimg')).visibility + ':' + document.getElementById('gifimg').hasAttribute('data-igf-foreign')"
        let want = "friend:shown words:gone name:gone gif:shown|hidden:true"
        var state = ""
        for _ in 0..<100 {
            try await Task.sleep(nanoseconds: 300_000_000)
            state = (try? await web.evaluateJavaScript(js) as? String) ?? ""
            if state == want { break }
        }
        XCTAssertEqual(state, want)
    }

    /// In the app's own web view: a sponsored post and a suggestion go, a friend's post stays, with nothing on the page
    /// saying why.
    func testAdsAndSuggestionsAreGoneInTheApp() async throws {
        let vc = try app()
        let web = try page(in: vc)
        let html = """
        <div role="main"><div role="feed">
          <div role="article" id="friend"><h4><a href="/a">A friend</a></h4><span dir="auto">New pedal board</span></div>
          <div role="article" id="ad"><h4><a href="/b">Shop</a></h4><span>Sponsored</span><span dir="auto">Buy now</span></div>
          <div role="article" id="sugg"><span>Suggested for you</span><span>Follow</span></div>
        </div></div>
        """
        try await idle(web)
        web.loadHTMLString(html, baseURL: URL(string: "https://m.facebook.com/groups/pedals/")!)
        let js = "['friend','ad','sugg'].map(i => i + ':' + (getComputedStyle(document.getElementById(i)).display === 'none' ? 'gone' : 'shown')).join(' ') + '|' + /Hidden/.test(document.body.innerText)"
        var state = ""
        for _ in 0..<30 {
            try await Task.sleep(nanoseconds: 300_000_000)
            state = (try? await web.evaluateJavaScript(js) as? String) ?? ""
            if state.hasPrefix("friend:shown ad:gone sugg:gone") { break }
        }
        XCTAssertEqual(state, "friend:shown ad:gone sugg:gone|false")
    }

    /// The app's menu holds its own items, and no other app's name is in it or in the note before an account is removed.
    func testTheMenuIsThisAppsOwn() throws {
        let menu = SiteMenuViewController(.init(hidePick: {}, reload: {}, pickAccount: { _ in }, seenChanged: {}, update: nil, newer: nil, version: "0.1.999"))
        menu.view.frame = CGRect(x: 0, y: 0, width: 390, height: 700)
        menu.view.layoutIfNeeded()
        func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
        var rows: [String] = [], words: [String] = [Accounts.removeNote, menu.title ?? ""]
        words += all(try XCTUnwrap(menu.tableView.tableHeaderView)).compactMap { ($0 as? UILabel)?.text }
        for s in 0..<menu.numberOfSections(in: menu.tableView) {
            words.append(menu.tableView(menu.tableView, titleForHeaderInSection: s) ?? "")
            for r in 0..<menu.tableView(menu.tableView, numberOfRowsInSection: s) {
                let cell = menu.tableView(menu.tableView, cellForRowAt: IndexPath(row: r, section: s))
                let c = try XCTUnwrap(cell.contentConfiguration as? UIListContentConfiguration)
                XCTAssertFalse((c.text ?? "").isEmpty, "a row with no name")
                rows.append(c.text ?? "")
                words += [c.text ?? "", c.secondaryText ?? "", cell.accessibilityLabel ?? "", cell.accessoryView?.accessibilityLabel ?? ""]
            }
        }
        XCTAssertEqual(rows, ["Hide a picture", "Reload", Accounts.current.name])
        XCTAssertTrue(Accounts.removeNote.contains("Facebook"))
        for other in ["Instagram", "YouTube", "Reddit"] { XCTAssertFalse(words.joined(separator: " ").contains(other), "\(other) in the Facebook app's menu") }
    }

    /// The menu as it opens, kept as a picture to look at (the run's facebook-review artifact).
    func testTheMenuIsKeptAsAPicture() async throws {
        let vc = try app()
        let window = try XCTUnwrap(vc.view.window)
        vc.showInstagramMenu()
        try await Task.sleep(nanoseconds: 1_500_000_000)
        let shot = XCTAttachment(image: UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) })
        shot.name = "Facebook-menu"
        shot.lifetime = .keepAlways
        add(shot)
        await withCheckedContinuation { done in vc.dismiss(animated: false) { done.resume() } }
    }

    func testThePageKeepsToTheSafeArea() throws {
        let vc = try app()
        vc.view.layoutIfNeeded()
        let web = try page(in: vc)
        let frame = web.convert(web.bounds, to: vc.view)
        XCTAssertEqual(frame.minY, vc.view.safeAreaInsets.top, accuracy: 0.5)
        XCTAssertEqual(frame.maxY, vc.view.bounds.height - vc.view.safeAreaInsets.bottom, accuracy: 0.5)
    }
}
