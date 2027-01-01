import XCTest
import WebKit
@testable import Browser

/// The Instagram filter: suggestive posts are removed on instagram.com, judged on the phone.
@MainActor
final class InstagramFilterTests: XCTestCase {
    override func setUp() async throws { await ColdStart.waitOut(classifier: true) } // a cold simulator, once (ColdStart.swift)

    private func browser() throws -> BrowserViewController {
        try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }.compactMap { $0.rootViewController as? BrowserViewController }.first)
    }

    /// Waits until the page says a condition holds (polled every 50 ms), up to a limit; true if it held. A cold
    /// simulator (the first test of a run, the classifier warming its model) can take many seconds to show a page.
    private func until(_ web: WKWebView, _ js: String, seconds: Double = 120) async throws -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end {
            if (try? await web.evaluateJavaScript("!!(\(js))") as? Bool) == true { return true }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        return false
    }

    func testTheFilterFilesAreInTheApp() {
        for name in ["filter-config", "rules", "bridge-ios", "ig-core", "ig-filter", "ig-tidy", "ig-seen", "fb-tidy", "reddit-filter", "classifier", "clip", "clip-worker"] {
            XCTAssertNotNil(Bundle.main.url(forResource: name, withExtension: "js", subdirectory: "shared"), "\(name).js")
        }
        XCTAssertNotNil(Bundle.main.url(forResource: "classifier", withExtension: "html", subdirectory: "shared"))
        XCTAssertNotNil(Bundle.main.url(forResource: "nsfwjs.min", withExtension: "js", subdirectory: "shared/vendor"))
    }

    func testOnlyInstagramsImageHostsAreFetched() {
        XCTAssertTrue(InstagramFilter.isMediaHost(URL(string: "https://scontent-iad3-1.cdninstagram.com/v/t51.jpg")!))
        XCTAssertTrue(InstagramFilter.isMediaHost(URL(string: "https://scontent.xx.fbcdn.net/x.jpg")!))
        XCTAssertFalse(InstagramFilter.isMediaHost(URL(string: "https://example.com/x.jpg")!))
        XCTAssertFalse(InstagramFilter.isMediaHost(URL(string: "http://scontent.cdninstagram.com/x.jpg")!))
        XCTAssertFalse(InstagramFilter.isMediaHost(URL(string: "https://cdninstagram.com.evil.example/x.jpg")!))
        XCTAssertTrue(InstagramFilter.isMediaHost(URL(string: "https://lookaside.fbsbx.com/x.jpg")!), "Facebook's second picture host")
    }

    /// Reddit (Reddit.swift; built, not open; Reddit stays blocked on the phone, which this does not
    /// touch). In the Browser too, Reddit's own feeds and adult-named subreddits never open and nothing is on the
    /// list, so the Browser is no easier a way in than the Reddit app; and the Reddit app is not this one.
    func testRedditsRulesHoldInTheBrowserToo() {
        XCTAssertFalse(Flavor.isReddit)
        XCTAssertFalse(RedditRules.isOpen)
        let decide = { (s: String) in Policy.decide(request: URLRequest(url: URL(string: s)!), isMainFrame: true) }
        for s in ["https://www.reddit.com/r/all/", "https://old.reddit.com/r/popular/", "https://www.reddit.com/r/gonewild/", "https://www.reddit.com/over18?dest=x",
                  "https://www.reddit.com/", "https://www.reddit.com/r/diypedals/"] {
            if case .block = decide(s) {} else { XCTFail("\(s) must not open") }
        }
        XCTAssertEqual(decide("https://example.com/"), .allow, "other sites are untouched")
        // The Browser keeps picture hosts' own pages closed too (SafeSearch.swift, pictureSites); Reddit's
        // media list itself stays the Reddit app's.
        XCTAssertEqual(decide("https://www.wikipedia.org/"), .allow, "the media list is the Reddit app's, not the Browser's")
        XCTAssertNil(Flavor.rewrite(URL(string: "https://www.reddit.com/r/diypedals/")!), "only the Reddit app moves Reddit to its plain pages")
        XCTAssertEqual(Flavor.rewrite(URL(string: "https://www.reddit.com/search?q=a&include_over_18=on")!)?.absoluteString, "https://www.reddit.com/search?q=a")
    }

    /// The model loads in WebKit on the phone and scores a plain picture as not suggestive.
    func testTheClassifierScoresAPlainImage() async throws {
        _ = try browser()
        let image = UIGraphicsImageRenderer(size: CGSize(width: 300, height: 400)).image { ctx in
            UIColor.systemTeal.setFill(); ctx.fill(CGRect(x: 0, y: 0, width: 300, height: 400))
            UIColor.systemYellow.setFill(); ctx.fill(CGRect(x: 40, y: 60, width: 200, height: 120))
        }
        let data = try XCTUnwrap(InstagramFilter.dataURL(image))
        let answer: Classifier.Answer = await withCheckedContinuation { done in Classifier.shared.classify(data) { done.resume(returning: $0) } }
        guard case let .scores(s) = answer else { return XCTFail("the classifier answered \(answer)") }
        // Both judges answered; the revealing judge also gives its Attire share (YouTube's question).
        XCTAssertTrue(Set(["Drawing", "Hentai", "Neutral", "Porn", "Sexy", "Revealing"]).isSubset(of: Set(s.keys)), "both judges answered: \(s.keys.sorted())")
        XCTAssertLessThan(s["Sexy"] ?? 1, 0.45)
        XCTAssertLessThan(s["Revealing"] ?? 1, 0.6, "a plain picture is not revealing clothing")
        // The revealing-clothing judge runs in its lanes (workers, clip-worker.js), served from the app's own files.
        // On a slow simulator the page's own copy of the model may answer first; a lane comes in within minutes.
        var clip = FilterStats.shared.model["clip"] as? [String: Any]
        for _ in 0..<90 where (clip?["mode"] as? String) != "workers" {
            try await Task.sleep(nanoseconds: 2_000_000_000)
            let _: Classifier.Answer = await withCheckedContinuation { done in Classifier.shared.classify(data) { done.resume(returning: $0) } }
            clip = FilterStats.shared.model["clip"] as? [String: Any]
        }
        XCTAssertEqual(clip?["mode"] as? String, "workers", "the judge's lanes: \(String(describing: clip))")
        XCTAssertGreaterThanOrEqual((clip?["lanes"] as? NSNumber)?.intValue ?? 0, 1)
        // The same picture again, twice at once: the same scores.
        let both: [Classifier.Answer] = await withCheckedContinuation { done in
            var got: [Classifier.Answer] = []
            for _ in 0..<2 { Classifier.shared.classify(data) { got.append($0); if got.count == 2 { done.resume(returning: got) } } }
        }
        for answer in both {
            guard case let .scores(t) = answer else { return XCTFail("the classifier answered \(answer)") }
            XCTAssertEqual(t, s)
        }
    }

    /// How many lanes the judge gets follows the phone's cores and memory.
    func testTheJudgesLanesFollowThePhone() {
        let gb: UInt64 = 1_073_741_824
        XCTAssertEqual(Classifier.lanesFor(cores: 6, memory: 6 * gb - 300_000_000), 3, "an iPhone 13 Pro")
        XCTAssertEqual(Classifier.lanesFor(cores: 6, memory: 4 * gb - 300_000_000), 2)
        XCTAssertEqual(Classifier.lanesFor(cores: 2, memory: 2 * gb), 1)
    }

    /// A picture judged once is answered from its kept scores: found again whatever server and signature its address
    /// carries, kept without the address, only when both judges answered, and dropped when the judges change.
    func testScoresOfAPictureAreKeptAndFoundAgain() {
        let a = URL(string: "https://scontent-iad3-1.cdninstagram.com/v/t51.2885-15/123_n.jpg?stp=dst-jpg_e35_p640x640&_nc_ht=scontent-iad3-1.cdninstagram.com&_nc_cat=1&oh=00_AAA&oe=6543")!
        let b = URL(string: "https://scontent-mia3-2.cdninstagram.com/v/t51.2885-15/123_n.jpg?_nc_cat=7&stp=dst-jpg_e35_p640x640&oh=00_BBB&oe=7777&_nc_sid=x")!
        let bigger = URL(string: "https://scontent-iad3-1.cdninstagram.com/v/t51.2885-15/123_n.jpg?stp=dst-jpg_e35_p1080x1080&oh=00_AAA&oe=6543")!
        XCTAssertEqual(ScoreCache.key(for: a), ScoreCache.key(for: b), "the same picture from another server, signed again")
        XCTAssertNotEqual(ScoreCache.key(for: a), ScoreCache.key(for: bigger), "another size is another picture")
        XCTAssertFalse(ScoreCache.key(for: a).contains("123"), "a hash, not the address")

        let file = FileManager.default.temporaryDirectory.appendingPathComponent("scores-\(UUID().uuidString).json")
        let cache = ScoreCache(file: file, stamp: "one")
        let s = ["Drawing": 0.1, "Hentai": 0.0, "Neutral": 0.8, "Porn": 0.0, "Sexy": 0.1, "Revealing": 0.2]
        cache.put(ScoreCache.key(for: a), s)
        cache.put("half", ["Neutral": 0.9, "Sexy": 0.1]) // one judge only: not kept
        XCTAssertEqual(cache.scores(for: ScoreCache.key(for: b)), s)
        XCTAssertNil(cache.scores(for: "half"))
        XCTAssertEqual(cache.count, 1)
        cache.save(wait: true)
        XCTAssertEqual(ScoreCache(file: file, stamp: "one").scores(for: ScoreCache.key(for: a)), s, "kept across launches")
        XCTAssertNil(ScoreCache(file: file, stamp: "two").scores(for: ScoreCache.key(for: a)), "new judges start empty")
        let text = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
        XCTAssertFalse(text.isEmpty)
        XCTAssertFalse(text.contains("cdninstagram") || text.contains("123_n"), "no addresses are kept")
        try? FileManager.default.removeItem(at: file)
    }

    /// What goes to the mini PC about the filter is timing only: never what was hidden or why.
    func testTheFiltersTimingCarriesNoReasons() {
        let stats = FilterStats()
        for n in ["hidden-sexy", "hidden-text", "hidden-by-hand", "seen-skipped", "wait-0", "wait-2", "judged-clean", "judged-flagged", "page-hung"] { stats.count(n) }
        let t = stats.timing()
        XCTAssertGreaterThanOrEqual(t["judged"] as? Int ?? 0, 2)
        XCTAssertGreaterThanOrEqual(t["wait-2"] as? Int ?? 0, 1)
        XCTAssertGreaterThanOrEqual(t["page-hung"] as? Int ?? 0, 1)
        XCTAssertNil(t.keys.first { $0.hasPrefix("hidden") || $0.hasPrefix("seen") || $0 == "judged-flagged" || $0 == "judged-clean" }, "\(t.keys.sorted())")
        XCTAssertNotNil(try? JSONSerialization.data(withJSONObject: t))
    }

    /// In the app's own web view, on an instagram.com page: a post whose caption is suggestive is removed, a plain one
    /// stays. The page cannot see the filter (it runs in its own content world).
    func testASuggestiveCaptionIsRemovedInTheApp() async throws {
        let browser = try browser()
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 700)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        // Warm this exact view and origin before timing the fixture. The simulator can start another
        // WebContent process here even after ColdStart warmed its separate about:blank view.
        let origin = URL(string: "https://www.instagram.com/?variant=following")!
        let marker = "warm-\(UUID().uuidString)"
        web.loadHTMLString("<p id='\(marker)'>ready</p>", baseURL: origin)
        let processReady = try await until(web, "document.readyState === 'complete' && !!document.getElementById('\(marker)')", seconds: 180)
        XCTAssertTrue(processReady, "the fixture's WebContent process is ready")
        guard processReady else { return }
        let html = """
        <html><body data-caption-fixture="\(marker)"><main>
        <article id="plain"><div>New pedal day #fuzz</div></article>
        <article id="hot"><div>new set #lingerie</div></article>
        </main></body></html>
        """
        web.loadHTMLString(html, baseURL: origin)
        let pageShown = try await until(web, "document.readyState === 'complete' && document.body?.getAttribute('data-caption-fixture') === '\(marker)' && location.href === 'https://www.instagram.com/?variant=following'")
        XCTAssertTrue(pageShown, "the test's page is on screen")
        var gone: [String] = []
        for _ in 0..<50 {
            try await Task.sleep(nanoseconds: 300_000_000)
            gone = (try? await web.evaluateJavaScript("[...document.querySelectorAll('[data-igf-gone]')].map(e => e.id)") as? [String]) ?? []
            if !gone.isEmpty { break }
        }
        XCTAssertEqual(gone, ["hot"])
        // Discreet: the post collapses, with no words on the page. A hidden feed post keeps one
        // invisible pixel, not display:none, so the feed keeps loading past it.
        // A post removed while it is on screen goes blank where it is (nothing under it moves) and
        // closes up once it is off screen; either is hidden.
        let shown = try? await web.evaluateJavaScript("(() => { const e = document.getElementById('hot'), cs = getComputedStyle(e); if (e.hasAttribute('data-igx') && e.hasAttribute('data-igx-fold') && cs.display === 'none') return 'folded'; return e.hasAttribute('data-igx') && e.getBoundingClientRect().height > 1 && getComputedStyle(e.firstElementChild).visibility === 'hidden' ? 'blank' : 'shown:' + cs.display + ':' + e.getBoundingClientRect().height; })() + '|' + document.body.innerText") as? String
        // A hidden post is blanked in place (everything in it invisible), and on the home feed a post
        // on the first screen or below it then folds out (docs/instagram-filter-design.md); either is hidden.
        let how = shown?.components(separatedBy: "|").first
        XCTAssertTrue(how == "blank" || how == "folded", "a hidden post is blank in place or folded out of the home feed: \(how ?? "nil")")
        XCTAssertFalse(shown?.contains("Hidden") ?? true, "nothing on the page says why")
        let seen = try? await web.evaluateJavaScript("typeof window.IGFilterRules + typeof window.__igFilter") as? String
        XCTAssertEqual(seen, "undefinedundefined", "the page cannot see the filter")
    }

    /// Not on Instagram: nothing happens.
    func testOtherSitesAreUntouched() async throws {
        let browser = try browser()
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 700)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        web.loadHTMLString("<article id='a'>#lingerie</article>", baseURL: URL(string: "https://example.com/")!)
        let pageShown = try await until(web, "document.readyState !== 'loading' && location.href === 'https://example.com/'")
        XCTAssertTrue(pageShown, "the test's page is on screen")
        try await Task.sleep(nanoseconds: 2_000_000_000)
        let n = try? await web.evaluateJavaScript("document.querySelectorAll('[data-igf-gone]').length") as? Int
        XCTAssertEqual(n, 0)
    }

    /// Instagram's prompts to open its app are hidden on instagram.com, in the app's own web view.
    func testOpenAppPromptsAreHiddenInTheApp() async throws {
        let browser = try browser()
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 700)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        web.loadHTMLString("<main><a id='a' href='https://apps.apple.com/app/instagram/id389801252'>Open app</a><button id='b'>Open Instagram</button><article id='c'>pedals</article></main>", baseURL: URL(string: "https://www.instagram.com/?variant=following")!) // the feed, where the app opens
        let pageShown = try await until(web, "document.readyState !== 'loading' && location.href === 'https://www.instagram.com/?variant=following'")
        XCTAssertTrue(pageShown, "the test's page is on screen")
        var hidden: [String] = []
        for _ in 0..<30 {
            try await Task.sleep(nanoseconds: 300_000_000)
            hidden = (try? await web.evaluateJavaScript("['a','b','c'].filter(id => getComputedStyle(document.getElementById(id)).display === 'none')") as? [String]) ?? []
            if hidden.count >= 2 { break }
        }
        XCTAssertEqual(hidden, ["a", "b"])
    }

    /// The search page, plain: the field and the results stay; suggested and trending sections, the Top and Reels tabs
    /// and videos go.
    func testTheSearchPageIsPlainInTheApp() async throws {
        let browser = try browser()
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 800)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        let html = """
        <main><input id="q" placeholder="Search">
        <div role="tablist"><a role="tab" id="top" href="#">Top</a><a role="tab" id="reels" href="#">Reels</a><a role="tab" id="accounts" href="#">Accounts</a></div>
        <a id="acct" href="/pedalshop/">pedalshop</a><a id="tag" href="/explore/tags/fuzz/">#fuzz</a>
        <div id="sugg"><div><span>Suggested for you</span><a href="#">See all</a></div><div><a href="/a/">a</a><a href="/b/">b</a></div></div>
        <video id="v" style="width:200px;height:300px"></video></main>
        """
        web.loadHTMLString(html, baseURL: URL(string: "https://www.instagram.com/explore/search/")!)
        let pageShown = try await until(web, "document.readyState !== 'loading' && location.href === 'https://www.instagram.com/explore/search/'")
        XCTAssertTrue(pageShown, "the test's page is on screen")
        let js = "['q','acct','tag','accounts','top','reels','sugg','v'].map(i => { let e = document.getElementById(i); for (; e; e = e.parentElement) if (getComputedStyle(e).display === 'none') return i + ':gone'; return i + ':shown'; }).join(' ')"
        var state = ""
        for _ in 0..<30 {
            try await Task.sleep(nanoseconds: 300_000_000)
            state = (try? await web.evaluateJavaScript(js) as? String) ?? ""
            if state.contains("sugg:gone") && state.contains("v:gone") && state.contains("reels:gone") && state.contains("tag:gone") { break }
        }
        // a hashtag result goes with the tag pages (2026-12-17); accounts stay
        XCTAssertEqual(state, "q:shown acct:shown tag:gone accounts:shown top:gone reels:gone sugg:gone v:gone")
    }

    /// No Explore (2026-12-17): the Explore page goes to the search field, its tag, place and keyword pages to the
    /// Following feed; the search field, the suggestions page (its own rule) and everything else are left as they are.
    func testExploreIsClosed() {
        let f = { (s: String) in Flavor.rewrite(URL(string: s)!)?.absoluteString }
        XCTAssertEqual(f("https://www.instagram.com/explore/"), "https://www.instagram.com/explore/search/")
        XCTAssertEqual(f("https://www.instagram.com/explore"), "https://www.instagram.com/explore/search/")
        for s in ["https://www.instagram.com/explore/tags/fuzz/", "https://www.instagram.com/explore/locations/1/x/",
                  "https://www.instagram.com/explore/search/keyword/?q=x", "https://www.instagram.com/popular/x/",
                  "https://www.instagram.com/explore/grid/", "https://instagram.com/EXPLORE/Tags/x/",
                  "https://www.instagram.com/explore//tags/x/"] {
            XCTAssertEqual(f(s), (URL(string: s)!.host == "instagram.com" ? "https://instagram.com" : "https://www.instagram.com") + "/?variant=following", s)
        }
        XCTAssertNil(f("https://www.instagram.com/explore/search/"), "the search field stays: accounts by name")
        XCTAssertNil(f("https://www.instagram.com/explore/people/"), "the suggestions page has its own rule in the page")
        for s in ["https://www.instagram.com/pedalshop/", "https://www.instagram.com/direct/inbox/", "https://www.instagram.com/notifications/",
                  "https://www.instagram.com/p/abc/", "https://www.instagram.com/?variant=following", "https://example.com/explore/"] {
            XCTAssertNil(f(s), s)
        }
    }

    /// Instagram's home feed is the Following feed.
    func testTheHomeFeedIsTheFollowingFeed() {
        let f = { (s: String) in Flavor.followingFeed(for: URL(string: s)!)?.absoluteString }
        XCTAssertEqual(f("https://www.instagram.com/"), "https://www.instagram.com/?variant=following")
        XCTAssertEqual(f("https://www.instagram.com"), "https://www.instagram.com/?variant=following")
        XCTAssertEqual(f("https://instagram.com/?hl=en"), "https://instagram.com/?hl=en&variant=following")
        XCTAssertNil(f("https://www.instagram.com/?variant=favorites"), "a variant is left as it is")
        XCTAssertNil(f("https://www.instagram.com/?variant=following"))
        XCTAssertEqual(f("https://www.instagram.com/?variant=home"), "https://www.instagram.com/?variant=following", "Instagram's suggested feed is not a choice")
        XCTAssertNil(f("https://www.instagram.com/p/abc/"), "a post is left as it is")
        XCTAssertNil(f("https://www.instagram.com/pedalshop/"))
        XCTAssertNil(f("https://example.com/"), "another site is left as it is")
    }

    /// Facebook's News Feed goes to Notifications in the Browser too.
    func testFacebooksHomeGoesToNotifications() {
        XCTAssertEqual(Flavor.rewrite(URL(string: "https://www.facebook.com/")!)?.absoluteString, "https://www.facebook.com/notifications/")
        XCTAssertEqual(Flavor.rewrite(URL(string: "https://m.facebook.com/home.php")!)?.absoluteString, "https://m.facebook.com/notifications/")
        XCTAssertNil(Flavor.rewrite(URL(string: "https://www.facebook.com/marketplace/")!))
        XCTAssertNil(Flavor.rewrite(URL(string: "https://example.com/")!))
    }

    /// Work tools are left as they are: Ads Manager's and Business Suite's own "/" are not Facebook's home. The feed
    /// still goes.
    func testWorkSurfacesAreNotSentToNotifications() {
        XCTAssertFalse(Flavor.workScopes.isEmpty, "the work list is read from filter-config.js")
        XCTAssertNil(Flavor.rewrite(URL(string: "https://adsmanager.facebook.com/")!))
        XCTAssertNil(Flavor.rewrite(URL(string: "https://business.facebook.com/")!))
        XCTAssertNil(Flavor.rewrite(URL(string: "https://www.facebook.com/professional_dashboard/")!))
        XCTAssertTrue(Flavor.isWorkSurface(URL(string: "https://business.facebook.com/latest/inbox/all")!))
        XCTAssertFalse(Flavor.isWorkSurface(URL(string: "https://www.facebook.com/")!), "the feed is never a work surface")
        XCTAssertEqual(Flavor.rewrite(URL(string: "https://www.facebook.com/")!)?.absoluteString, "https://www.facebook.com/notifications/")
    }

    /// The tab bar on the search page keeps its tabs: Home, Search, Messages, Profile, and no Reels tab.
    func testTheTabBarKeepsItsTabsOnTheSearchPage() async throws {
        let browser = try browser()
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 800)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        let html = """
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <main><input id="q" placeholder="Search"><div role="progressbar" id="spin"></div></main>
        <div id="bar" style="position:fixed;bottom:0;left:0;right:0;display:flex">
        <div style="flex:1"><a id="home" href="/?variant=following"><svg width="24" height="24" aria-label="Home"></svg></a></div>
        <div style="flex:1"><a id="search" href="/explore/"><svg width="24" height="24" aria-label="Search"></svg><span>Explore</span></a></div>
        <div style="flex:1"><a id="reels" href="/reels/"><svg width="24" height="24"></svg><span>Reels</span></a></div>
        <div style="flex:1"><a id="msgs" href="/direct/inbox/"><svg width="24" height="24"></svg></a></div>
        <div style="flex:1"><a id="me" href="/owner/"><svg width="24" height="24"></svg></a></div></div>
        """
        web.loadHTMLString(html, baseURL: URL(string: "https://www.instagram.com/explore/search/")!)
        let pageShown = try await until(web, "document.readyState !== 'loading' && location.href === 'https://www.instagram.com/explore/search/'")
        XCTAssertTrue(pageShown, "the test's page is on screen")
        let js = "['home','search','reels','msgs','me','spin'].map(i => { let e = document.getElementById(i); for (; e; e = e.parentElement) if (getComputedStyle(e).display === 'none') return i + ':gone'; return i + ':shown'; }).join(' ')"
        var state = ""
        for _ in 0..<30 {
            try await Task.sleep(nanoseconds: 300_000_000)
            state = (try? await web.evaluateJavaScript(js) as? String) ?? ""
            if state.contains("reels:gone") && state.contains("spin:gone") { break }
        }
        XCTAssertEqual(state, "home:shown search:shown reels:gone msgs:shown me:shown spin:gone")
    }

    /// Accounts by name: a matching row goes entirely, an ordinary one stays.
    func testAccountsByNameInTheApp() async throws {
        let browser = try browser()
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 800)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        let html = """
        <meta name="viewport" content="width=device-width, initial-scale=1"><meta charset="utf-8">
        <main><input id="q" value="amy"><div><a id="ok" href="/amy.pedals/"><span>amy.pedals</span><span>Amy | Fuzz boxes</span></a></div>
        <div><a id="bad" href="/amy_x/"><span>amy_x</span><span>Amy | OnlyFans</span></a></div></main>
        """
        web.loadHTMLString(html, baseURL: URL(string: "https://www.instagram.com/explore/search/")!)
        let loaded = try await until(web, "document.getElementById('ok') && document.getElementById('bad') && location.pathname === '/explore/search/'")
        XCTAssertTrue(loaded, "the test's page is on screen")
        let ran = try await until(web, "Number(document.documentElement.getAttribute('data-igf-pass') || 0) >= 1")
        XCTAssertTrue(ran, "the filter finished a pass over it (its account checks included)")
        let js = "['ok','bad'].map(i => { const e = document.getElementById(i); return i + (getComputedStyle(e).visibility === 'hidden' && !!e.closest('[data-igx]') ? ':gone' : ':shown'); }).join(' ')"
        var state = ""
        for _ in 0..<20 {
            state = (try? await web.evaluateJavaScript(js) as? String) ?? ""
            if state == "ok:shown bad:gone" { break }
            try await Task.sleep(nanoseconds: 300_000_000)
        }
        let runs = try? await web.evaluateJavaScript("document.documentElement.getAttribute('data-igf-acc') || 'never ran'") as? String
        XCTAssertEqual(state, "ok:shown bad:gone", "account checks: \(runs ?? "?")")
    }

    /// Hidden by hand: after the menu's circle-slash, a tap hides that post; the record is kept and its id remembered.
    func testHideAPictureByHandInTheApp() async throws {
        let browser = try browser()
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 800)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        let html = """
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <main><article id="post"><a href="/p/BYHAND9/"><img id="pic" width="300" height="300" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="></a><div>pedals</div></article></main>
        """
        web.loadHTMLString(html, baseURL: URL(string: "https://www.instagram.com/?variant=following")!)
        let loaded = try await until(web, "document.getElementById('pic') && document.getElementById('pic').complete")
        XCTAssertTrue(loaded, "the test's page is on screen")
        // Picking starts once the filter on this page is listening (a slow simulator can take longer than a fixed wait).
        var picking = false
        for _ in 0..<40 where !picking {
            try await Task.sleep(nanoseconds: 250_000_000)
            browser.startHidePick(in: web) // this test's page (the app's own tab is another web view)
            try await Task.sleep(nanoseconds: 100_000_000)
            picking = (try? await web.evaluateJavaScript("document.documentElement.hasAttribute('data-igf-picking')") as? Bool) ?? false
        }
        XCTAssertTrue(picking, "the circle-slash starts picking")
        _ = try? await web.evaluateJavaScript("(() => { const r = document.getElementById('pic').getBoundingClientRect(); document.getElementById('pic').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 20 })); return true; })()")
        var gone = false
        for _ in 0..<20 {
            try await Task.sleep(nanoseconds: 300_000_000)
            gone = (try? await web.evaluateJavaScript("document.getElementById('post').hasAttribute('data-igx') && getComputedStyle(document.getElementById('pic')).visibility === 'hidden'") as? Bool) ?? false
            if gone && HiddenByHand.shared.ids.contains("instagram:BYHAND9") { break }
        }
        XCTAssertTrue(gone, "the post is hidden")
        XCTAssertTrue(HiddenByHand.shared.ids.contains("instagram:BYHAND9"), "its id is remembered on the phone")
    }

    /// Links to the native app or the App Store are recognised (the Instagram app ignores them; Flavor.swift).
    func testNativeAppLinksAreRecognised() {
        for s in ["instagram://media?id=1", "itms-apps://apps.apple.com/app/id389801252", "https://apps.apple.com/us/app/instagram/id389801252", "https://instagram.app.link/abc", "fb://profile"] {
            XCTAssertTrue(Policy.isNativeAppLink(URL(string: s)!), s)
        }
        for s in ["https://www.instagram.com/", "https://www.instagram.com/p/abc/", "https://example.com/"] {
            XCTAssertFalse(Policy.isNativeAppLink(URL(string: s)!), s)
        }
        // The Browser itself still hands other apps' links to them.
        XCTAssertEqual(Policy.decide(request: URLRequest(url: URL(string: "instagram://media?id=1")!), isMainFrame: true), .openOutside)
    }

    /// Each added account has its own data store; the first is the default store, so its sign-in stays.
    func testAccountsKeepTheirOwnStores() {
        let saved = (UserDefaults.standard.data(forKey: "ig.accounts"), UserDefaults.standard.string(forKey: "ig.account.current"))
        defer {
            UserDefaults.standard.set(saved.0, forKey: "ig.accounts")
            UserDefaults.standard.set(saved.1, forKey: "ig.account.current")
        }
        UserDefaults.standard.removeObject(forKey: "ig.accounts")
        UserDefaults.standard.removeObject(forKey: "ig.account.current")
        XCTAssertEqual(Accounts.all.map(\.id), ["default"])
        XCTAssertNil(Accounts.store(for: Accounts.current).identifier, "the first account is the default store")
        let two = Accounts.add()
        XCTAssertEqual(Accounts.all.count, 2)
        XCTAssertEqual(two.name, "Account 2")
        let store = Accounts.store(for: two)
        XCTAssertEqual(store.identifier?.uuidString, two.id)
        Accounts.select(two.id)
        XCTAssertEqual(Accounts.current.id, two.id)
        Accounts.learnName("pedalshop", for: two.id)
        XCTAssertEqual(Accounts.current.name, "pedalshop")
        Accounts.learnName("other", for: two.id) // a named account keeps its name
        XCTAssertEqual(Accounts.current.name, "pedalshop")
        Accounts.remove(two.id)
        XCTAssertEqual(Accounts.all.map(\.id), ["default"])
        XCTAssertEqual(Accounts.current.id, "default")
        Accounts.remove("default") // the first account cannot be removed
        XCTAssertEqual(Accounts.all.count, 1)
    }

    /// The filter's counts are kept by reason, on the phone, and read as plain lines.
    func testFilterCountsByReason() {
        let stats = FilterStats()
        for n in ["hidden-sexy", "hidden-sexy", "hidden-text", "hidden-unjudged-loading", "unjudged-unreadable", "restored", "judged-clean"] { stats.count(n) }
        let lines = stats.summary().joined(separator: "\n")
        XCTAssertTrue(lines.contains("picture"), lines)
        XCTAssertTrue(lines.contains("caption"), lines)
        XCTAssertTrue(lines.contains("Not judged: unreadable"), lines)
        stats.count("bad name with https://x.example/ in it")
        XCTAssertNil(stats.today().keys.first { $0.contains("/") || $0.contains(":") }, "no addresses are kept")
    }
}
