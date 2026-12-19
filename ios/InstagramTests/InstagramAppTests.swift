import XCTest
import WebKit
@testable import Instagram

/// The Instagram app's frame. The page keeps to the safe area; the strips by the status bar and the home indicator take
/// the colours of Instagram's header and tab bar, dark and light. Screenshots are attached to the test results.
@MainActor
final class InstagramAppTests: XCTestCase {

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

    func testRecentDockWithNavigationAndKeyboardDarkAndLight() async throws {
        let (vc, window) = try app(), web = try page(in: vc)
        let file = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "recent-layout", withExtension: "html"))
        let fixture = try String(contentsOf: file, encoding: .utf8)
        defer { window.overrideUserInterfaceStyle = .unspecified; vc.view.endEditing(true) }
        for style in [UIUserInterfaceStyle.dark, .light] {
            window.overrideUserInterfaceStyle = style
            let seed = "<script>localStorage.setItem('igx-recent-24h',JSON.stringify({'u:account_8':{at:Date.now(),contentAt:Date.now()},'u:account_10':{at:Date.now()-1000,contentAt:Date.now()-1000},'u:account_12':{at:Date.now()-2000,contentAt:Date.now()-2000}}));</script>"
            try await load(web, html: fixture.replacingOccurrences(of: "</head>", with: seed + "</head>"))
            let docked = try await until(web, "document.querySelectorAll('#igx-recent-pins a').length===3")
            XCTAssertTrue(docked)
            _ = try await web.evaluateJavaScript("document.dispatchEvent(new Event('touchstart',{bubbles:true}));scrollTo(0,99999)")
            try await Task.sleep(nanoseconds: 300_000_000)
            let clear = try await web.evaluateJavaScript("(() => { const p=document.getElementById('igx-recent-pins').getBoundingClientRect(),n=document.querySelector('nav').getBoundingClientRect(),r=[...document.querySelectorAll('.recent-row')].filter(x=>getComputedStyle(x).display!=='none').at(-1).getBoundingClientRect(),h=document.getElementById('home').getBoundingClientRect();return r.bottom<=p.top+1 && Math.abs(p.bottom-n.top)<1 && !!document.elementFromPoint(h.x+h.width/2,h.y+h.height/2)?.closest('nav') })()") as? Bool
            XCTAssertEqual(clear, true, "last ordinary row clears the dock and Home wins hit testing")
            func shot(_ phase: String) {
                let attachment = XCTAttachment(image: UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) })
                attachment.name = "Recent dock \(style == .dark ? "dark" : "light") \(phase)"
                attachment.lifetime = .keepAlways; add(attachment)
            }
            shot("closed")
            _ = try await web.evaluateJavaScript("scrollTo(0,0);document.getElementById('query').focus()")
            let keyboard = try await until(web, "visualViewport.height < innerHeight - 100", seconds: 6)
            XCTAssertTrue(keyboard, "software keyboard is visibly open, not merely a focused field")
            let visible = try await web.evaluateJavaScript("(() => {const r=document.getElementById('igx-recent-pins').getBoundingClientRect();return r.top>=visualViewport.offsetTop && r.bottom<=visualViewport.offsetTop+visualViewport.height+1 && r.height<=96})()") as? Bool
            XCTAssertEqual(visible, true, "bounded dock stays in the visible viewport above the keyboard")
            shot("keyboard")
            vc.view.endEditing(true)
            let closed = try await until(web, "Math.abs(visualViewport.height-innerHeight)<2", seconds: 6)
            XCTAssertTrue(closed)
            _ = try await web.evaluateJavaScript("localStorage.removeItem('igx-recent-24h')")
        }
    }

    func testAccountRecordsKeepIdentityAndContentVerdictsSeparate() throws {
        let suite = "account-fixture-" + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let accounts = AccountSearches(defaults: defaults), typed = TypedSearches(defaults: defaults)
        let now = Date()
        accounts.add("Account.Alpha", at: now); accounts.add("account_alpha", at: now)
        accounts.add("account.alpha", at: now.addingTimeInterval(-1))
        typed.add("@account.alpha", at: now, matched: true)
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let history = HistoryStore(directory: directory)
        let remote = RemoteSearches(fetch: { _ in })
        remote.set([RemoteSearches.Row(query: "@account.alpha", at: now, matched: false, site: false, account: "account.alpha")])
        let rows = RecentSearches.list(store: history, now: now, remote: remote, typed: typed, accounts: accounts)
        XCTAssertEqual(rows.filter { $0.account == "account.alpha" }.count, 1)
        XCTAssertEqual(rows.first { $0.account == "account.alpha" }?.matched, false)
        XCTAssertNotNil(rows.first { $0.account == "account_alpha" })
        XCTAssertEqual(rows.first { $0.account == nil && $0.query == "@account.alpha" }?.matched, true)
        remote.set([RemoteSearches.Row(query: "@account.alpha", at: now, matched: true, site: false, account: "account.alpha")])
        XCTAssertEqual(RecentSearches.list(store: history, now: now, remote: remote, typed: typed, accounts: accounts).first { $0.account == "account.alpha" }?.matched, true)
    }

    /// Waits until the page says a condition holds (polled every 50 ms), up to a limit; true if it held.
    private func until(_ web: WKWebView, _ js: String, seconds: Double = 8) async throws -> Bool {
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

    func testReturningAfterAnHourKeepsTheDocumentAndScroll() async throws {
        let (vc, _) = try app()
        let web = try page(in: vc)
        try await load(web)
        _ = try await web.evaluateJavaScript("window.sameDocument = true; scrollTo(0, 900); true")
        let loads = vc.documentLoadCount
        UserDefaults.standard.set(Date().addingTimeInterval(-3600).timeIntervalSince1970, forKey: "leftAt")
        vc.cameBack()
        try await Task.sleep(nanoseconds: 500_000_000) // observe a mistakenly scheduled navigation too
        XCTAssertEqual(vc.documentLoadCount, loads)
        let y = try await web.evaluateJavaScript("scrollY") as? Double
        let same = try await web.evaluateJavaScript("window.sameDocument") as? Bool
        XCTAssertEqual(y, 900)
        XCTAssertEqual(same, true)
    }

    func testColdLaunchKeepsSavedAddressAndRestoresScroll() async throws {
        let defaults = UserDefaults.standard
        let previousTabs = defaults.data(forKey: "tabs"), previousCurrent = defaults.string(forKey: "currentTab")
        defer { defaults.set(previousTabs, forKey: "tabs"); defaults.set(previousCurrent, forKey: "currentTab") }
        let address = URL(string: "https://www.instagram.com/?variant=following")!
        let tab = Tab(url: address)
        tab.scrollPosition = CGPoint(x: 0, y: 900)
        TabStore.save([tab], current: tab)
        let saved = BrowserViewController.tabsForLaunch(TabStore.load(), leftAt: Date().addingTimeInterval(-86400).timeIntervalSince1970)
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
