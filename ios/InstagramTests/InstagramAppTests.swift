import XCTest
import WebKit
import Network
@testable import Instagram

/// The Instagram app's frame. The page keeps to the safe area; the strips by the status bar and the home indicator take
/// the colours of Instagram's header and tab bar, dark and light. Screenshots are attached to the test results.
@MainActor
final class InstagramAppTests: XCTestCase {
    /// An address handed over by the Browser opens in the app's one page.
    func testAnAddressFromTheBrowserOpensInTheOnePage() async throws {
        let window = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }.first { $0.rootViewController is BrowserViewController })
        let vc = window.rootViewController as! BrowserViewController
        let web = try XCTUnwrap(vc.current.webView), tab = vc.current
        let link = try XCTUnwrap(URL(string: "ceinstagram://open?url=" + "https://www.instagram.com/p/Handed/?img_index=2".addingPercentEncoding(withAllowedCharacters: .alphanumerics)!))
        let address = try XCTUnwrap(SceneDelegate.address(handed: link))
        XCTAssertEqual(address.absoluteString, "https://www.instagram.com/p/Handed/?img_index=2")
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
    private func app() throws -> (BrowserViewController, UIWindow) {
        let window = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }.first { $0.rootViewController is BrowserViewController })
        return (window.rootViewController as! BrowserViewController, window)
    }

    /// The page's web view: the largest one on screen (the classifier's is a few points).
    private func page(in vc: BrowserViewController) throws -> WKWebView {
        func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
        return try XCTUnwrap(all(vc.view).compactMap { $0 as? WKWebView }.max { $0.bounds.width * $0.bounds.height < $1.bounds.width * $1.bounds.height })
    }

    /// A page shaped like Instagram's: viewport-fit=cover, a header at the top, a tab bar fixed at the bottom with
    /// env(safe-area-inset-bottom) padding, colours by the colour scheme.
    private let fixture = """
    <!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <style>
      :root { color-scheme: light dark; } body { margin: 0; background: rgb(255,255,255); font: 15px -apple-system; }
      header { position: sticky; top: 0; height: 44px; background: rgb(255,255,255); }
      nav { position: fixed; left: 0; right: 0; bottom: 0; height: 50px; padding-bottom: env(safe-area-inset-bottom); background: rgb(250,250,250); }
      @media (prefers-color-scheme: dark) { body, header { background: rgb(12,16,20); color: #f5f5f5 } nav { background: rgb(12,16,20) } }
      main { height: 2000px; }
    </style></head><body><header>Instagram</header><main></main><nav id="nav">tabs</nav></body></html>
    """

    private func load(_ web: WKWebView, html page: String? = nil, prepare: (() -> Void)? = nil) async throws {
        try await idle(web)
        prepare?()
        let token = UUID().uuidString
        let html = (page ?? fixture).replacingOccurrences(of: "<body>", with: "<body data-fixture='\(token)'>")
        web.loadHTMLString(html, baseURL: URL(string: "https://www.instagram.com/?variant=following")!) // the feed, where the app opens
        let ready = try await until(web, "document.body?.dataset.fixture === '\(token)' && document.readyState === 'complete' && document.documentElement.getAttribute('data-igt-settled') === '/?variant=following'", seconds: 15)
        XCTAssertTrue(ready, "the fixture and its navigation scripts have finished loading")
    }

    private func rgb(_ c: UIColor?) -> [Int] {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        (c ?? .clear).resolvedColor(with: .current).getRed(&r, green: &g, blue: &b, alpha: &a)
        return [r, g, b].map { Int(($0 * 255).rounded()) }
    }

    func testThePageKeepsToTheSafeArea() throws {
        let (vc, _) = try app()
        vc.view.layoutIfNeeded()
        let web = try page(in: vc)
        let frame = web.convert(web.bounds, to: vc.view)
        let safe = vc.view.safeAreaInsets
        XCTAssertGreaterThan(safe.top, 0, "a phone with a notch in the simulator")
        XCTAssertEqual(frame.minY, safe.top, accuracy: 0.5, "Instagram's header starts below the status bar")
        XCTAssertEqual(frame.maxY, vc.view.bounds.height - safe.bottom, accuracy: 0.5, "the website runs to the home-indicator strip: no bar of ours above it")
        XCTAssertGreaterThanOrEqual(safe.bottom, 20, "a phone with a home indicator in the simulator")
        func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
        XCTAssertFalse(all(vc.view).contains { $0.accessibilityIdentifier == "site-menu" }, "no corner button: the menu is a two-finger tap only")
        XCTAssertEqual(frame.width, vc.view.bounds.width, accuracy: 0.5)
        XCTAssertEqual(vc.topStrip.frame.height, safe.top, accuracy: 0.5)
        XCTAssertEqual(vc.bottomStrip.frame.height, safe.bottom, accuracy: 0.5)
    }

    func testTheStripsTakeInstagramsColoursDarkAndLight() async throws {
        let (vc, window) = try app()
        let web = try page(in: vc)
        defer { window.overrideUserInterfaceStyle = .unspecified }
        for (style, top, bottom) in [(UIUserInterfaceStyle.dark, [12, 16, 20], [12, 16, 20]), (.light, [255, 255, 255], [250, 250, 250])] {
            window.overrideUserInterfaceStyle = style
            try await load(web)
            await withCheckedContinuation { done in vc.matchStrips { done.resume() } }
            XCTAssertEqual(rgb(vc.topStrip.backgroundColor), top, "\(style == .dark ? "dark" : "light"): the status bar strip is the header's colour")
            XCTAssertEqual(rgb(vc.bottomStrip.backgroundColor), bottom, "\(style == .dark ? "dark" : "light"): the strip under the tab bar is the tab bar's colour")
            XCTAssertEqual(vc.preferredStatusBarStyle, style == .dark ? .lightContent : .darkContent)
            // The tab bar's own padding: env(safe-area-inset-bottom) is 0 inside the safe area, so no gap above the strip.
            let pad = try await web.evaluateJavaScript("getComputedStyle(document.getElementById('nav')).paddingBottom") as? String
            XCTAssertEqual(pad, "0px")
            let shot = XCTAttachment(image: UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) })
            shot.name = "Instagram frame, \(style == .dark ? "dark" : "light")"
            shot.lifetime = .keepAlways
            add(shot)
        }
    }

    /// With the corner button gone (2026-12-18), a newer build is still offered: the Update capsule over the page, its x
    /// puts that version's capsule away, and the two-finger menu keeps its Update line.
    func testAnUpdateIsStillOfferedWithoutTheCornerButton() async throws {
        let (vc, _) = try app()
        UserDefaults.standard.removeObject(forKey: "updateDismissedBuild")
        defer { vc.applyUpdate(build: 0, version: ""); UserDefaults.standard.removeObject(forKey: "updateDismissedBuild") }
        vc.applyUpdate(build: 999_999, version: "9.9.999")
        vc.view.layoutIfNeeded()
        func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
        let capsule = try XCTUnwrap(all(vc.view).first { $0.accessibilityIdentifier == "update" } as? UIButton)
        XCTAssertFalse(capsule.isHidden, "the Update capsule shows for a newer build")
        XCTAssertEqual(capsule.configuration?.title, "Update to 9.9.999")
        let f = capsule.convert(capsule.bounds, to: vc.view)
        XCTAssertTrue(vc.view.bounds.contains(f), "on screen")
        vc.showInstagramMenu()
        for _ in 0..<60 where vc.presentedViewController?.view.window == nil { try await Task.sleep(nanoseconds: 50_000_000) }
        let nav = try XCTUnwrap(vc.presentedViewController as? UINavigationController)
        let menu = try XCTUnwrap(nav.topViewController as? SiteMenuViewController)
        menu.view.layoutIfNeeded()
        var titles: [String] = []
        for section in 0..<menu.numberOfSections(in: menu.tableView) {
            for row in 0..<menu.tableView(menu.tableView, numberOfRowsInSection: section) {
                let cell = menu.tableView(menu.tableView, cellForRowAt: IndexPath(row: row, section: section))
                if let t = (cell.contentConfiguration as? UIListContentConfiguration)?.text ?? cell.textLabel?.text { titles.append(t) }
            }
        }
        XCTAssertTrue(titles.contains("Update to 9.9.999"), "the menu's Update line: \(titles)")
        await withCheckedContinuation { done in vc.dismiss(animated: false) { done.resume() } }
        vc.applyUpdate(build: 0, version: "")
        XCTAssertTrue(capsule.isHidden, "no newer build, no capsule")
    }

    /// The pages whose bottom edge Instagram uses most (the feed and a post with the tab bar; Search with its grid; a
    /// DM thread with its composer and no tab bar): nothing of ours is drawn over any of them, dark or light.
    func testNothingOfOursCoversAnyPage() async throws {
        let (vc, window) = try app()
        let web = try page(in: vc)
        defer { window.overrideUserInterfaceStyle = .unspecified }
        let tabs = "<nav id='nav' style='display:flex;justify-content:space-around;align-items:center'><span>Home</span><span>Search</span><span>Reels</span><span>DMs</span><span id='profile'>Profile</span></nav>"
        let pages = [
            ("Post", "<header>Post</header><main><div style='height:400px;background:#888'></div><p>Liked by friends</p></main>" + tabs),
            ("Search", "<header><input placeholder='Search' style='width:90%'></header><main style='display:grid;grid-template-columns:repeat(3,1fr);gap:2px'>" + String(repeating: "<div style='height:120px;background:#999'></div>", count: 24) + "</main>" + tabs),
            ("DM thread", "<header>Messages</header><main></main><nav id='nav' style='height:56px'><input id='composer' placeholder='Message...' style='width:70%;margin:10px'><span id='send'>Send</span></nav>"),
        ]
        for style in [UIUserInterfaceStyle.light, .dark] {
            window.overrideUserInterfaceStyle = style
            for (name, body) in pages {
                try await load(web, html: fixture.replacingOccurrences(of: "<header>Instagram</header><main></main><nav id=\"nav\">tabs</nav>", with: body))
                await withCheckedContinuation { done in vc.matchStrips { done.resume() } }
                vc.view.layoutIfNeeded()
                let page = web.convert(web.bounds, to: vc.view)
                func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
                // Shown only if it and every view above it is shown (the browser's own bars are hidden in this app).
                func shows(_ v: UIView) -> Bool { var x: UIView? = v; while let y = x, y !== vc.view { if y.isHidden || y.alpha < 0.01 { return false }; x = y.superview }; return v.window != nil }
                let ours = all(vc.view).filter { ($0 is UIButton) && shows($0) && $0.convert($0.bounds, to: vc.view).intersects(page) }
                XCTAssertTrue(ours.isEmpty, "\(name): no button of ours over the page: \(ours.map { $0.accessibilityIdentifier ?? "\(type(of: $0))" })")
                let shot = XCTAttachment(image: UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) })
                shot.name = "Nothing over the page, \(name), \(style == .dark ? "dark" : "light")"
                shot.lifetime = .keepAlways
                add(shot)
            }
        }
    }

    /// With the keyboard up the frame does not move: the page stays pinned to the safe area (WebKit scrolls inside it).
    func testTheFrameDoesNotJumpWithTheKeyboard() async throws {
        let (vc, _) = try app()
        let web = try page(in: vc)
        try await idle(web)
        web.loadHTMLString("<input id='q' autofocus style='margin-top:600px'>", baseURL: URL(string: "https://www.instagram.com/?variant=following")!) // the feed, where the app opens
        try await Task.sleep(nanoseconds: 1_000_000_000)
        let before = web.convert(web.bounds, to: vc.view)
        _ = try? await web.evaluateJavaScript("document.getElementById('q').focus()")
        try await Task.sleep(nanoseconds: 1_500_000_000)
        let after = web.convert(web.bounds, to: vc.view)
        XCTAssertEqual(before.minY, after.minY, accuracy: 0.5, "the header does not jump")
        vc.view.endEditing(true)
    }

    /// Waits until the page says a condition holds (polled every 50 ms), up to a limit; true if it held.
    private func until(_ web: WKWebView, _ js: String, seconds: Double = 60) async throws -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end {
            if (try? await web.evaluateJavaScript("!!(\(js))") as? Bool) == true { return true }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        return false
    }
    /// The scroll logic is done with the page at `path` (ig-tidy.js "navigation settled", data-igt-settled).
    private func settled(_ web: WKWebView, path: String) async throws -> Bool {
        try await until(web, "document.documentElement.getAttribute('data-igt-settled') === '\(path)'", seconds: 15)
    }

    /// A newly opened page starts at the top; Back keeps the place in the feed. Instagram changes pages by pushState,
    /// as this fixture does.
    func testANewPageStartsAtTheTopAndBackKeepsThePlace() async throws {
        let (vc, _) = try app()
        let web = try page(in: vc)
        let html = """
        <main id="m"></main><script>
        const feed = () => { m.innerHTML = Array.from({ length: 60 }, (_, i) => '<article style="height:300px">post ' + i + '</article>').join(''); };
        const comments = () => { m.innerHTML = '<div id="caption" style="height:120px">caption</div>' + Array.from({ length: 80 }, (_, i) => '<div style="height:60px">comment ' + i + '</div>').join('') + '<textarea id="add"></textarea>'; };
        feed();
        window.openComments = () => { history.pushState({}, '', '/p/P10/comments/'); comments(); document.getElementById('add').focus(); scrollTo(0, 99999); };
        addEventListener('popstate', () => { window.popped = true; feed(); scrollTo(0, 1200); });
        </script>
        """
        try await idle(web)
        web.loadHTMLString(html, baseURL: URL(string: "https://www.instagram.com/?variant=following")!) // the feed, where the app opens
        let loaded = try await until(web, "typeof openComments === 'function' && document.querySelectorAll('#m article').length === 60 && location.search === '?variant=following'", seconds: 15)
        XCTAssertTrue(loaded, "the test's page is on screen (not the app's own launch load)")
        let feedSettled = try await settled(web, path: "/?variant=following")
        XCTAssertTrue(feedSettled, "the filter is running on it and done with it")
        // The feed as its own history entry, as on Instagram (WebKit reloads a loadHTMLString page on Back, so the
        // first entry cannot be the feed); then the settling for that new page passes before the user "scrolls".
        _ = try? await web.evaluateJavaScript("history.pushState({}, '', '/?variant=following'); true")
        _ = try? await web.evaluateJavaScript("scrollTo(0, 1200); openComments(); true")
        let commentsSettled = try await settled(web, path: "/p/P10/comments/")
        XCTAssertTrue(commentsSettled, "the filter saw the comments page and finished settling it")
        let y = try await web.evaluateJavaScript("scrollY") as? Double
        let seen = try await web.evaluateJavaScript("[document.documentElement.getAttribute('data-igt-route'), document.documentElement.getAttribute('data-igt-top'), history.length, location.pathname].join(' | ')") as? String
        XCTAssertEqual(y, 0, "the comments page starts at the top (the filter saw: \(seen ?? "nothing"))")
        let focused = try await web.evaluateJavaScript("document.activeElement && document.activeElement.id") as? String
        XCTAssertNotEqual(focused, "add", "the comment box the page focused is let go")
        // Back, as Instagram's own page sees it: the address goes back without a new entry and popstate fires. (WebKit
        // skips history entries made by script without a tap when going Back, so history.back() from a test cannot
        // reach them.)
        let blur = try await web.evaluateJavaScript("document.documentElement.getAttribute('data-igt-blur') || 'none'") as? String
        XCTAssertNotEqual(blur, "failed", "the field could be let go")
        _ = try? await web.evaluateJavaScript("history.replaceState({}, '', '/?variant=following'); dispatchEvent(new PopStateEvent('popstate')); true")
        let backSettled = try await until(web, "window.popped === true && document.documentElement.getAttribute('data-igt-settled') === '/?variant=following'", seconds: 15)
        XCTAssertTrue(backSettled, "the filter saw Back and is done with the feed")
        let popped = try await web.evaluateJavaScript("window.popped === true") as? Bool
        XCTAssertEqual(popped, true, "Back was a history step inside the page (not a reload)")
        let back = try await web.evaluateJavaScript("scrollY") as? Double
        XCTAssertEqual(back, 1200, "Back returns to the same place in the feed")
    }

    /// Comes back after `minutes` away with the page as it is; the requests for a fresh feed it made. A fresh load is
    /// answered with `answer` at the feed's own address, so nothing reaches Instagram.
    private func comeBack(_ vc: BrowserViewController, after minutes: Double, answer: String) async throws -> [URLRequest] {
        var asked: [URLRequest] = []
        let real = BrowserViewController.startLoad
        defer { BrowserViewController.startLoad = real }
        BrowserViewController.startLoad = { web, request in asked.append(request); web.loadSimulatedRequest(request, responseHTML: answer) }
        UserDefaults.standard.set(Date().addingTimeInterval(-60 * minutes).timeIntervalSince1970, forKey: "leftAt")
        vc.cameBack()
        try await Task.sleep(nanoseconds: 1_000_000_000) // long enough to see a load that should not happen
        return asked
    }
    private var newFeed: String { fixture.replacingOccurrences(of: "<body>", with: "<body data-feed='new'>") }

    /// The app's own scripts run in the filter's world and in the page's (what they do is tested in filter/test/ig-fold.test.mjs).
    func testTheAppsOwnScriptsRun() async throws {
        let (vc, _) = try app()
        let web = try page(in: vc)
        try await load(web)
        let page = try await web.evaluateJavaScript("window.__igAppPage === true") as? Bool
        XCTAssertEqual(page, true)
        // The filter's world is asked by an event (a call into that world links a library older systems do not have). A
        // script missing from the app stops this build by itself (InstagramFilter.own).
        let own = try await web.evaluateJavaScript("document.dispatchEvent(new Event('igapp-work')); document.documentElement.getAttribute('data-igapp-work')") as? String
        XCTAssertEqual(own, "none")
    }

    func testComingBackToTheFeedAfterTenMinutesLoadsItFreshAtTheTop() async throws {
        let (vc, _) = try app()
        let web = try page(in: vc)
        for minutes in [10.1, 20, 600] {
            try await load(web)
            _ = try await web.evaluateJavaScript("window.oldDocument = true; scrollTo(0, 900); true")
            let asked = try await comeBack(vc, after: minutes, answer: newFeed)
            XCTAssertEqual(asked.map(\.url), [Flavor.home], "one fresh load after \(minutes) minutes")
            XCTAssertEqual(asked.first?.cachePolicy, .reloadRevalidatingCacheData)
            let fresh = try await until(web, "document.body?.dataset.feed === 'new' && window.oldDocument === undefined && document.readyState === 'complete'", seconds: 15)
            XCTAssertTrue(fresh, "the new feed is on screen")
            try await Task.sleep(nanoseconds: 500_000_000)
            let y = try await web.evaluateJavaScript("scrollY") as? Double
            XCTAssertEqual(y, 0, "at its top")
        }
    }

    func testAShortLookAwayKeepsTheFeedAndThePlace() async throws {
        let (vc, _) = try app()
        let web = try page(in: vc)
        for minutes in [0.1, 5, 9.8] {
            try await load(web)
            _ = try await web.evaluateJavaScript("window.oldDocument = true; scrollTo(0, 900); true")
            let asked = try await comeBack(vc, after: minutes, answer: newFeed)
            XCTAssertTrue(asked.isEmpty, "\(minutes) minutes away loads nothing")
            let kept = try await until(web, "window.oldDocument === true && scrollY === 900", seconds: 2)
            XCTAssertTrue(kept)
        }
    }

    /// Everything but the plain feed is left as it was, however long the absence.
    func testOtherPagesAndUnfinishedWorkAreKept() async throws {
        let (vc, _) = try app()
        let web = try page(in: vc)
        let pages = ["a thread": "/direct/t/123/", "the inbox": "/direct/inbox/", "a post": "/p/P10/", "its comments": "/p/P10/comments/", "a profile": "/somebody/",
                     "a story": "/stories/somebody/123/", "a new post": "/create/style/", "Favorites": "/?variant=favorites", "search": "/explore/search/"]
        for (name, path) in pages {
            try await load(web)
            _ = try await web.evaluateJavaScript("window.oldDocument = true; history.pushState({}, '', '\(path)'); true")
            for _ in 0..<60 where web.url?.absoluteString.hasSuffix(path) != true { try await Task.sleep(nanoseconds: 50_000_000) }
            let asked = try await comeBack(vc, after: 600, answer: newFeed)
            XCTAssertTrue(asked.isEmpty, name)
            let kept = try await web.evaluateJavaScript("window.oldDocument === true") as? Bool
            XCTAssertEqual(kept, true, name)
        }
        let work = ["a composer": "<div role='dialog' aria-label='Create new post' style='height:90px'>crop</div>",
                    "a comments sheet": "<div role='dialog' style='height:90px'>comments</div>",
                    "a comment half written": "<textarea>hello</textarea>",
                    "a message half written": "<div contenteditable='true' role='textbox'>hello</div>"]
        for (name, html) in work {
            try await load(web)
            _ = try await web.evaluateJavaScript("window.oldDocument = true; document.querySelector('main').innerHTML = \"\(html)\"; true")
            let asked = try await comeBack(vc, after: 600, answer: newFeed)
            XCTAssertTrue(asked.isEmpty, name)
        }
        // An empty field and Instagram's own question hold nothing.
        try await load(web)
        _ = try await web.evaluateJavaScript("document.querySelector('main').innerHTML = \"<textarea></textarea><div role='dialog' style='height:90px'>Turn on notifications<button>Not Now</button></div>\"; true")
        let asked = try await comeBack(vc, after: 600, answer: newFeed)
        XCTAssertEqual(asked.count, 1)
    }

    /// The phone's own web engine, a server that lets everything be kept for an hour: the home request still reaches the
    /// server every time, a plain one does not, and the page's script is not fetched again.
    func testAFreshLoadAsksTheServer() async throws {
        let server = try CountingServer()
        defer { server.stop() }
        let port = try await server.start()
        let web = WKWebView(frame: .zero)
        let url = URL(string: "http://localhost:\(port)/feed")!
        func open(_ request: URLRequest) async throws {
            _ = try? await web.evaluateJavaScript("window.old = true; true")
            web.load(request)
            let done = try await until(web, "window.old === undefined && window.ran === true && document.readyState === 'complete'", seconds: 15)
            XCTAssertTrue(done)
        }
        try await open(URLRequest(url: url))
        _ = try await web.evaluateJavaScript("location.href = '/other'; true")
        let away = try await until(web, "location.pathname === '/other' && document.readyState === 'complete'", seconds: 15)
        XCTAssertTrue(away)
        try await open(URLRequest(url: url))
        XCTAssertEqual(server.count("/feed"), 1, "the control: a plain load is answered from the phone's copy")
        var fresh = BrowserViewController.request(for: Flavor.home)
        fresh.url = url
        try await open(fresh)
        XCTAssertEqual(server.count("/feed"), 2, "a fresh load asks the server")
        _ = try await web.evaluateJavaScript("window.old = true; location.reload(); true")
        let again = try await until(web, "window.old === undefined && window.ran === true", seconds: 15)
        XCTAssertTrue(again)
        XCTAssertEqual(server.count("/feed"), 3, "Home at the top (a reload) asks the server")
        XCTAssertEqual(BrowserViewController.request(for: URL(string: "https://www.instagram.com/somebody/")!).cachePolicy, .useProtocolCachePolicy)
    }

    /// Home tapped on the feed, in the app's own web view.
    func testHomeOnTheFeedGoesUpThenAsksForNewPosts() async throws {
        let (vc, _) = try app()
        let web = try page(in: vc)
        let html = fixture.replacingOccurrences(of: ">tabs<", with: "><a id='home' href='/'>Home</a><")
        try await load(web, html: html)
        _ = try await web.evaluateJavaScript("window.oldDocument = true; scrollTo(0, 900); document.getElementById('home').click(); true")
        let up = try await until(web, "window.oldDocument === true && scrollY === 0", seconds: 3)
        XCTAssertTrue(up, "part way down: to the top, nothing loaded")
        let loads = vc.documentLoadCount
        _ = try await web.evaluateJavaScript("document.getElementById('home').click(); true")
        for _ in 0..<200 where !web.isLoading && vc.documentLoadCount == loads { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertTrue(web.isLoading || vc.documentLoadCount > loads, "at the top: the feed is asked for again")
        try await idle(web)
    }

    func testColdLaunchKeepsSavedAddressAndRestoresScroll() async throws {
        let defaults = UserDefaults.standard
        let previousTabs = defaults.data(forKey: "tabs"), previousCurrent = defaults.string(forKey: "currentTab")
        defer { defaults.set(previousTabs, forKey: "tabs"); defaults.set(previousCurrent, forKey: "currentTab") }
        let address = URL(string: "https://www.instagram.com/?variant=following")!
        let tab = Tab(url: address)
        tab.scrollPosition = CGPoint(x: 0, y: 900)
        TabStore.save([tab], current: tab)
        let stale = BrowserViewController.tabsForLaunch(TabStore.load(), leftAt: Date().addingTimeInterval(-86400).timeIntervalSince1970)
        XCTAssertEqual(stale.tabs[stale.current].url, address)
        XCTAssertNil(stale.tabs[stale.current].scrollPosition, "the feed opened again a day later starts at its top")
        let saved = BrowserViewController.tabsForLaunch(TabStore.load(), leftAt: Date().addingTimeInterval(-120).timeIntervalSince1970)
        let restored = saved.tabs[saved.current]
        XCTAssertEqual(restored.url, address)
        XCTAssertEqual(restored.scrollPosition, CGPoint(x: 0, y: 900))
        XCTAssertNil(restored.webView, "a cold launch has no retained document")
        let (vc, _) = try app()
        let web = try page(in: vc)
        vc.current.url = restored.url
        vc.current.scrollPosition = restored.scrollPosition
        try await load(web) { vc.prepareRestore(vc.current, in: web) }
        let atSavedPosition = try await until(web, "scrollY === 900")
        XCTAssertTrue(atSavedPosition, "saved offset: \(web.scrollView.contentOffset), size: \(web.scrollView.contentSize), remaining: \(String(describing: vc.current.scrollPosition))")
        let profileAddress = URL(string: "https://www.instagram.com/sample/")!
        XCTAssertEqual(BrowserViewController.tabsForLaunch(([Tab(url: profileAddress)], 0), leftAt: 1).tabs[0].url, profileAddress)
    }

    func testRepeatedRecoveryPausesAndManualRetryKeepsTheAddress() async throws {
        let (vc, _) = try app()
        var web = try page(in: vc)
        try await load(web)
        let address = try XCTUnwrap(web.url)
        vc.current.recoveredAddresses.removeAll()
        vc.webViewWebContentProcessDidTerminate(web)
        web.stopLoading()
        XCTAssertNil(vc.current.blocked, "the first failure may recover automatically")
        XCTAssertEqual(vc.current.url, address)
        try await load(web)
        // The retry budget has no rolling time window: a later hang spends the same address's budget.
        vc.remakeStuckPage()
        XCTAssertEqual(vc.current.blocked?.retry, address)
        XCTAssertEqual(vc.current.blocked?.automaticRetry, false)
        let loads = vc.documentLoadCount
        vc.cameBack()
        XCTAssertEqual(vc.documentLoadCount, loads, "returning cannot restart a paused recovery")
        XCTAssertNotNil(vc.current.blocked)
        vc.retryIfWaiting(manual: true)
        web = try page(in: vc)
        web.stopLoading()
        XCTAssertNil(vc.current.blocked)
        XCTAssertEqual(vc.current.url, address)
        XCTAssertTrue(vc.current.recoveredAddresses.isEmpty)
        try await load(web)
        vc.remakeStuckPage()
        let replacement = try page(in: vc)
        replacement.stopLoading()
        XCTAssertFalse(replacement === web, "a hung page gets a new web view")
        XCTAssertEqual(vc.current.url, address)
        try await load(replacement)
        vc.webViewWebContentProcessDidTerminate(replacement)
        XCTAssertEqual(vc.current.blocked?.automaticRetry, false, "a crash after a hang also pauses")
        vc.retryIfWaiting(manual: true)
        try await load(try page(in: vc))
    }

    func testSavedPositionSurvivesAChangeInZoom() async throws {
        let (vc, _) = try app()
        let web = try page(in: vc)
        try await load(web)
        web.scrollView.setZoomScale(2, animated: false)
        defer { web.scrollView.setZoomScale(1, animated: false) }
        for _ in 0..<60 where abs(web.scrollView.zoomScale - 2) > 0.01 {
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        XCTAssertEqual(web.scrollView.zoomScale, 2, accuracy: 0.01)
        _ = try await web.evaluateJavaScript("scrollTo(0, 900); true")
        for _ in 0..<60 where abs(web.scrollView.contentOffset.y / web.scrollView.zoomScale - 900) > 1 {
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        vc.rememberPlace()
        XCTAssertEqual(try XCTUnwrap(vc.current.scrollPosition).y, 900, accuracy: 1)
        web.scrollView.setZoomScale(1, animated: false)
        try await load(web) { vc.prepareRestore(vc.current, in: web) }
        let restored = try await until(web, "scrollY === 900")
        XCTAssertTrue(restored, "the saved CSS position survives a new zoom scale")
    }

    func testRecoveryKeepsPermittedAddresses() {
        for route in ["/?variant=following", "/somebody/", "/direct/t/123/", "/p/123/"] {
            let address = URL(string: "https://www.instagram.com" + route)!
            XCTAssertEqual(BrowserViewController.recoveryAddress(address), address)
        }
        XCTAssertEqual(BrowserViewController.recoveryAddress(URL(string: "https://example.com")), Flavor.home)
        XCTAssertEqual(BrowserViewController.recoveryAddress(nil), Flavor.home)
        XCTAssertTrue(Flavor.isHome(URL(string: "https://www.instagram.com/?variant=following")!))
        XCTAssertTrue(Flavor.isHome(URL(string: "https://www.instagram.com/")!))
        XCTAssertFalse(Flavor.isHome(URL(string: "https://www.instagram.com/someone/")!))
        XCTAssertFalse(Flavor.isHome(URL(string: "https://www.instagram.com/direct/inbox/")!))
        XCTAssertFalse(Flavor.isHome(URL(string: "https://example.com/")!))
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
        XCTAssertEqual(rows, ["Collapse seen posts", "Hide a picture", "Reload", Accounts.current.name])
        XCTAssertTrue(Accounts.removeNote.contains("Instagram"))
        for other in ["Facebook", "YouTube", "Reddit"] { XCTAssertFalse(words.joined(separator: " ").contains(other), "\(other) in the Instagram app's menu") }
    }

    func testTheMenuAndAccountsFollowBothAppearances() async throws {
        let (vc, window) = try app()
        let web = try page(in: vc)
        let animations = UIView.areAnimationsEnabled
        UIView.setAnimationsEnabled(false)
        vc.applyUpdate(build: Int.max, version: "0.1.999")
        defer { window.overrideUserInterfaceStyle = .unspecified; UIView.setAnimationsEnabled(animations); vc.applyUpdate(build: 0, version: "0.1") }
        func shot(_ name: String) {
            let attachment = XCTAttachment(image: UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) })
            attachment.name = name; attachment.lifetime = .keepAlways; add(attachment)
        }
        func descendants(_ view: UIView) -> [UIView] { view.subviews.flatMap { [$0] + descendants($0) } }
        func doneButton(in view: UIView) -> UIButton? {
            descendants(view).compactMap { $0 as? UIButton }.first {
                ($0.title(for: .normal) == "Done" || $0.titleLabel?.text == "Done") && $0.window != nil && !$0.isHidden && $0.alpha > 0.99 && $0.bounds.width > 0
            }
        }
        func openMenu() async throws -> (UINavigationController, SiteMenuViewController, UIButton) {
            vc.showInstagramMenu()
            for _ in 0..<60 where vc.presentedViewController?.view.window == nil { try await Task.sleep(nanoseconds: 50_000_000) }
            let nav = try XCTUnwrap(vc.presentedViewController as? UINavigationController)
            for _ in 0..<60 where nav.isBeingPresented || nav.transitionCoordinator != nil || doneButton(in: nav.navigationBar) == nil {
                try await Task.sleep(nanoseconds: 50_000_000)
            }
            nav.view.layoutIfNeeded()
            return (nav, try XCTUnwrap(nav.topViewController as? SiteMenuViewController), try XCTUnwrap(doneButton(in: nav.navigationBar)))
        }
        for style in [UIUserInterfaceStyle.light, .dark] {
            let theme = style == .dark ? "dark" : "light"
            window.overrideUserInterfaceStyle = style
            try await load(web)
            let appearanceReady = try await until(web, "matchMedia('(prefers-color-scheme: dark)').matches === \(style == .dark ? "true" : "false") && getComputedStyle(document.body).backgroundColor === '\(style == .dark ? "rgb(12, 16, 20)" : "rgb(255, 255, 255)")'")
            XCTAssertTrue(appearanceReady)
            vc.view.layoutIfNeeded()
            for y in [0, 700, 1400] {
                _ = try await web.evaluateJavaScript("scrollTo(0, \(y)); true")
                shot("Feed-\(theme)-\(y)")
            }
            let (_, capturedMenu, _) = try await openMenu()
            XCTAssertEqual(capturedMenu.traitCollection.userInterfaceStyle, style)
            shot("Menu-\(theme)")
            let done = try XCTUnwrap(capturedMenu.navigationItem.rightBarButtonItem)
            let action = try XCTUnwrap(done.action)
            let target = try XCTUnwrap(done.target)
            XCTAssertTrue(done.isEnabled)
            XCTAssertTrue(UIApplication.shared.sendAction(action, to: target, from: done, for: nil), "the visible bar item's configured action is handled")
            for _ in 0..<60 where vc.presentedViewController != nil { try await Task.sleep(nanoseconds: 50_000_000) }
            XCTAssertNil(vc.presentedViewController, "Menu's visible Done control dismisses it")
            let (nav, menu, _) = try await openMenu()
            XCTAssertEqual(menu.traitCollection.userInterfaceStyle, style)
            menu.view.layoutIfNeeded()
            let accountRow = IndexPath(row: 0, section: menu.numberOfSections(in: menu.tableView) - 1)
            menu.tableView(menu.tableView, didSelectRowAt: accountRow)
            for _ in 0..<30 where !(nav.topViewController is AccountsViewController) { try await Task.sleep(nanoseconds: 50_000_000) }
            let accounts = try XCTUnwrap(nav.topViewController as? AccountsViewController)
            for _ in 0..<60 where accounts.view.window == nil || accounts.traitCollection.userInterfaceStyle != style {
                try await Task.sleep(nanoseconds: 50_000_000)
            }
            XCTAssertEqual(accounts.traitCollection.userInterfaceStyle, style)
            accounts.view.layoutIfNeeded()
            shot("Accounts-\(theme)")
            await withCheckedContinuation { done in vc.dismiss(animated: false) { done.resume() } }
        }
    }

    func testFeedPictureCountsContainOnlySessionTotals() {
        let counter = FeedPictures()
        counter.record(["https://s.cdninstagram.com/a.jpg?oh=first", "https://s.cdninstagram.com/b.jpg"])
        counter.record(["https://other.cdninstagram.com/a.jpg?oh=second", "https://example.com/not-counted.jpg"])
        XCTAssertEqual(counter.counts, ["feed-drawn": 3, "feed-repeated": 1])
        XCTAssertEqual(FeedPictures().counts, ["feed-drawn": 0, "feed-repeated": 0])
    }

    func testTheAppTransportIsOfflineUnderTests() {
        XCTAssertTrue(BrowserViewController.underTest)
        XCTAssertNil(ServerTransport.base)
        XCTAssertEqual(ServerTransport.name, "")
    }

    /// No long-press previews in the Instagram app (holding a story is Instagram's own gesture).
    func testNoLinkPreviews() throws {
        let (vc, _) = try app()
        XCTAssertFalse(try page(in: vc).allowsLinkPreview)
    }

    /// A page that did not open for want of a connection offers "Try again"; a page the app does not open, "Go back".
    func testAPageThatDidNotOpenOffersToTryAgain() throws {
        func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
        let view = BlockedView()
        var tried = 0, back = 0
        view.onRetry = { tried += 1 }
        view.onBack = { back += 1 }
        view.show(title: "This page did not open", reason: "The Internet connection appears to be offline.", address: "instagram.com", calm: true, retry: true)
        let button = try XCTUnwrap(all(view).compactMap { $0 as? UIButton }.first)
        XCTAssertEqual(button.title(for: .normal), "Try again")
        button.sendActions(for: .touchUpInside)
        XCTAssertEqual([tried, back], [1, 0])
        view.show(title: "This app opens Instagram only", reason: "Links to other sites do not open here.", address: "example.com")
        XCTAssertEqual(button.title(for: .normal), "Go back")
        button.sendActions(for: .touchUpInside)
        XCTAssertEqual([tried, back], [1, 1])
    }

    /// A stopped search says "No results" and nothing more; its arrow goes back. A page that is not opened keeps its screen.
    func testAStoppedSearchSaysNoResults() throws {
        func all(_ v: UIView) -> [UIView] { v.isHidden ? [] : [v] + v.subviews.flatMap(all) }
        let view = BlockedView(frame: CGRect(x: 0, y: 0, width: 390, height: 700))
        var back = 0
        view.onBack = { back += 1 }
        view.show(title: SearchBlock.termTitle, reason: SearchBlock.termReason, address: "instagram.com")
        view.layoutIfNeeded()
        XCTAssertEqual(all(view).compactMap { ($0 as? UILabel)?.text }, ["No results"])
        let buttons = all(view).compactMap { $0 as? UIButton }
        XCTAssertEqual(buttons.map(\.accessibilityLabel), ["Back"])
        buttons.first?.sendActions(for: .touchUpInside)
        XCTAssertEqual(back, 1)
        for (name, style) in [("light", UIUserInterfaceStyle.light), ("dark", .dark)] {
            view.overrideUserInterfaceStyle = style
            let a = XCTAttachment(image: UIGraphicsImageRenderer(bounds: view.bounds).image { view.layer.render(in: $0.cgContext) })
            a.name = "Stopped-search-\(name)"; a.lifetime = .keepAlways; add(a)
        }
        view.show(title: "This app opens Instagram only", reason: "Links to other sites do not open here.", address: "example.com")
        XCTAssertTrue(all(view).compactMap { ($0 as? UILabel)?.text }.contains("example.com"))
        XCTAssertFalse(all(view).compactMap { ($0 as? UIButton)?.accessibilityLabel }.contains("Back"))
    }

    func testCSSColoursAreRead() {
        XCTAssertEqual(rgb(BrowserViewController.colour(css: "rgb(12, 16, 20)")), [12, 16, 20])
        XCTAssertEqual(rgb(BrowserViewController.colour(css: "rgba(250, 250, 250, 1)")), [250, 250, 250])
        XCTAssertNil(BrowserViewController.colour(css: "rgba(0, 0, 0, 0)"))
        XCTAssertNil(BrowserViewController.colour(css: "transparent"))
    }

    /// The Instagram app opens Instagram only and ignores links to the native app; it starts on the Following feed.
    func testLinksStayOnTheWeb() {
        XCTAssertTrue(Flavor.isInstagram)
        XCTAssertEqual(Flavor.home.absoluteString, "https://www.instagram.com/?variant=following")
        XCTAssertEqual(Policy.decide(request: URLRequest(url: URL(string: "instagram://media?id=1")!), isMainFrame: true), .ignore)
        XCTAssertEqual(Policy.decide(request: URLRequest(url: URL(string: "https://apps.apple.com/app/id389801252")!), isMainFrame: true), .ignore)
        XCTAssertEqual(Policy.decide(request: URLRequest(url: URL(string: "https://www.instagram.com/p/abc/")!), isMainFrame: true), .allow)
        if case .block = Policy.decide(request: URLRequest(url: URL(string: "https://example.com/")!), isMainFrame: true) {} else { XCTFail("other sites stay out") }
    }
}

/// A web server on this machine for one test: every answer may be kept for an hour, and every request is counted.
final class CountingServer {
    private let listener: NWListener
    private let queue = DispatchQueue(label: "counting-server")
    private var counts: [String: Int] = [:]
    init() throws { listener = try NWListener(using: .tcp, on: .any) }
    func count(_ path: String) -> Int { queue.sync { counts[path] ?? 0 } }
    func stop() { listener.cancel() }
    func start() async throws -> UInt16 {
        listener.newConnectionHandler = { [weak self] connection in
            guard let self else { return }
            connection.start(queue: self.queue)
            connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, _, _ in
                let line = data.flatMap { String(data: $0, encoding: .utf8) }?.split(separator: " ") ?? []
                let path = line.count > 1 ? String(line[1]) : "/"
                self.counts[path, default: 0] += 1
                let script = path == "/app.js"
                let body = script ? "window.ran = true;" : "<!doctype html><title>t</title><script src='/app.js'></script>"
                let head = "HTTP/1.1 200 OK\r\nContent-Type: \(script ? "text/javascript" : "text/html")\r\nCache-Control: max-age=3600\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n"
                connection.send(content: Data((head + body).utf8), completion: .contentProcessed { _ in connection.cancel() })
            }
        }
        listener.start(queue: queue)
        for _ in 0..<100 {
            if case .ready = listener.state, let port = listener.port?.rawValue, port != 0 { return port }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        throw URLError(.cannotConnectToHost)
    }
}
