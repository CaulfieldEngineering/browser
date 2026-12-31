import AVFoundation
import XCTest
import WebKit
@testable import YouTube

/// The YouTube app: YouTube and Google's sign-in only, no Restricted Mode, Shorts off, the laptop's YouTube filter, every
/// search in History, Incognito and the history controls gone, and sound that goes on when the app is left (the last
/// is measured on the real app by ios/YouTubeUITests). The pages here are shaped like m.youtube.com as it was read live
/// on 2026-12-17 (signed out); they prove the app's rules, not that YouTube's signed-in pages match.
@MainActor
final class YouTubeAppTests: XCTestCase {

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
    private func wait(_ web: WKWebView, for js: String, equal want: String, tries: Int = 60) async -> String {
        var state = ""
        for _ in 0..<tries {
            try? await Task.sleep(nanoseconds: 250_000_000)
            state = (try? await web.evaluateJavaScript(js) as? String) ?? ""
            if state == want { break }
        }
        return state
    }

    func testItIsTheYouTubeApp() {
        XCTAssertTrue(Flavor.isYouTube && Flavor.isSiteApp && Flavor.hasSiteMenu && !Flavor.isInstagram && !Flavor.isFacebook && !Flavor.isReddit)
        XCTAssertEqual(Flavor.name, "YouTube")
        XCTAssertEqual(Flavor.feedApp, "youtube", "it reports to the phone feed as its own app")
        XCTAssertEqual(Flavor.installPage, "https://caulfieldengineering.github.io/browser-install/youtube/")
        XCTAssertEqual(Flavor.home.absoluteString, "https://m.youtube.com/")
    }

    func testYouTubeAndSignInOnly() {
        let decide = { (s: String) in Policy.decide(request: URLRequest(url: URL(string: s)!), isMainFrame: true) }
        for s in ["https://m.youtube.com/", "https://m.youtube.com/watch?v=VTKotmKqG4c", "https://www.youtube.com/@deathbyaudioeffects",
                  "https://youtu.be/VTKotmKqG4c", "https://m.youtube.com/feed/subscriptions", "https://m.youtube.com/results?search_query=fuzz+pedal+demo",
                  "https://accounts.google.com/ServiceLogin?service=youtube", "https://accounts.youtube.com/accounts/SetSID", "https://consent.youtube.com/m",
                  "https://www.google.com/accounts/SetSID"] {
            XCTAssertEqual(decide(s), .allow, s)
        }
        for s in ["https://example.com/", "https://www.instagram.com/", "https://www.google.com/search?q=x", "https://images.google.com/", "https://youtube.com.evil.example/"] {
            if case .block = decide(s) {} else { XCTFail("other sites stay out: \(s)") }
        }
        XCTAssertEqual(decide("youtube://watch?v=VTKotmKqG4c"), .ignore, "the real YouTube app is not opened from here")
        XCTAssertEqual(decide("vnd.youtube:VTKotmKqG4c"), .ignore)
        XCTAssertEqual(decide("https://apps.apple.com/app/youtube/id544007664"), .ignore)
        XCTAssertTrue(Policy.isOwnInstall(URL(string: "itms-services://?action=download-manifest&url=https://caulfieldengineering.github.io/browser-install/youtube/manifest.plist")!))
    }

    /// Shorts are off, as on the laptop: a Shorts address opens YouTube's home.
    func testShortsOpenYouTubesHome() {
        let r = { (s: String) in Flavor.rewrite(URL(string: s)!)?.absoluteString }
        XCTAssertEqual(r("https://m.youtube.com/shorts/2H1Xx-nfFpE"), "https://m.youtube.com/")
        XCTAssertEqual(r("https://www.youtube.com/shorts/2H1Xx-nfFpE?feature=share"), "https://www.youtube.com/")
        XCTAssertEqual(r("https://m.youtube.com/shorts"), "https://m.youtube.com/")
        XCTAssertNil(r("https://m.youtube.com/watch?v=VTKotmKqG4c"))
        XCTAssertNil(r("https://m.youtube.com/"))
        XCTAssertNil(r("https://m.youtube.com/@someone/videos"))
    }

    /// A search with a matched word is stopped on arrival, as in the Browser, and is a stopped row; an ordinary one opens.
    func testAMatchedSearchIsStoppedAsInTheBrowser() {
        let decide = { (s: String) in Policy.decide(request: URLRequest(url: URL(string: s)!), isMainFrame: true) }
        if case .block = decide("https://m.youtube.com/results?search_query=bikini+try+on") {} else { XCTFail("a matched search is stopped") }
        if case .block = decide("https://m.youtube.com/results?search_query=femdom") {} else { XCTFail("a named word is stopped") }
        XCTAssertEqual(decide("https://m.youtube.com/results?search_query=fuzz+pedal+demo"), .allow)
        XCTAssertEqual(decide("https://m.youtube.com/results?search_query=latex+tutorial+for+beginners"), .block(title: SearchBlock.termTitle, reason: SearchBlock.termReason),
                       "latex in any spelling but LaTeX, as everywhere else")
        if case .block = decide("https://m.youtube.com/hashtag/bikini") {} else { XCTFail("a hashtag's page is a search by its word") }
        XCTAssertEqual(decide("https://m.youtube.com/hashtag/guitarpedals"), .allow)
        XCTAssertTrue(HistoryRecorder.stoppedOnArrival(URL(string: "https://m.youtube.com/results?search_query=bikini+try+on")!))
        XCTAssertFalse(HistoryRecorder.stoppedOnArrival(URL(string: "https://m.youtube.com/results?search_query=fuzz+pedal+demo")!))
    }

    /// YouTube's links handed to the app open in it; anything else does not.
    func testLinksHandedToTheApp() {
        let a = { (s: String) in YouTubeApp.address(handed: URL(string: s)!)?.absoluteString }
        XCTAssertEqual(a("https://youtu.be/VTKotmKqG4c?t=10"), "https://youtu.be/VTKotmKqG4c?t=10")
        XCTAssertEqual(a("https://www.youtube.com/watch?v=VTKotmKqG4c"), "https://www.youtube.com/watch?v=VTKotmKqG4c")
        XCTAssertEqual(a("ceyoutube://open?url=https%3A%2F%2Fm.youtube.com%2Fwatch%3Fv%3DVTKotmKqG4c"), "https://m.youtube.com/watch?v=VTKotmKqG4c")
        XCTAssertEqual(a("youtube://watch?v=VTKotmKqG4c"), "https://m.youtube.com/watch?v=VTKotmKqG4c")
        XCTAssertEqual(a("youtube://www.youtube.com/watch?v=VTKotmKqG4c"), "https://m.youtube.com/watch?v=VTKotmKqG4c")
        XCTAssertEqual(a("vnd.youtube:VTKotmKqG4c"), "https://m.youtube.com/watch?v=VTKotmKqG4c")
        XCTAssertNil(a("https://example.com/watch?v=1"))
        XCTAssertNil(a("ceyoutube://open?url=https%3A%2F%2Fexample.com%2F"))
    }

    func testTheShareSheetGetsTheShortAddress() {
        let s = { (u: String) in YouTubeApp.shareAddress(URL(string: u)!).absoluteString }
        XCTAssertEqual(s("https://m.youtube.com/watch?v=VTKotmKqG4c&pp=ygUPZnV6eiBwZWRhbCBkZW1v&ra=m"), "https://youtu.be/VTKotmKqG4c")
        XCTAssertEqual(s("https://m.youtube.com/watch?v=VTKotmKqG4c&t=42s"), "https://youtu.be/VTKotmKqG4c?t=42s")
        XCTAssertEqual(s("https://m.youtube.com/@deathbyaudioeffects?ra=m"), "https://www.youtube.com/@deathbyaudioeffects")
        XCTAssertEqual(s("https://m.youtube.com/playlist?list=PL1&pp=x"), "https://www.youtube.com/playlist?list=PL1")
    }

    /// The laptop's YouTube filter and settings are what run here; the general page guard is not (it would hold the
    /// video being watched).
    func testTheFilterIsTheLaptopsYouTubeFilter() throws {
        XCTAssertEqual(InstagramFilter.scriptNames, ["filter-config", "rules", "bridge-ios", "=yt-config", "hide-rules", "=yt-hide-rules", "hide-engine", "youtube-filter", "yt-tidy", "typed", "attempt-lock"])
        XCTAssertFalse(InstagramFilter.scriptNames.contains("web-guard"))
        for name in ["youtube-filter", "yt-tidy", "yt-background", "hide-engine", "hide-rules", "typed", "classifier", "clip"] {
            XCTAssertNotNil(Bundle.main.url(forResource: name, withExtension: "js", subdirectory: "shared"), "\(name).js")
        }
        XCTAssertNotNil(Bundle.main.url(forResource: "filter-config", withExtension: "json"), "the filter config is in the app")
        let config = YouTubeApp.configScript
        XCTAssertTrue(config.contains("__youtubeConfig = {"), "the laptop's youtube block")
        XCTAssertTrue(config.range(of: #""attire":0\.8[45]"#, options: .regularExpression) != nil, "the revealing-thumbnail line of 2026-12-04")
        XCTAssertTrue(config.contains("/shorts"), "the laptop's Shorts hide rule")
        XCTAssertTrue(InstagramFilter.isMediaHost(URL(string: "https://i.ytimg.com/vi/VTKotmKqG4c/hq720.jpg")!))
        XCTAssertFalse(InstagramFilter.isMediaHost(URL(string: "https://scontent.xx.fbcdn.net/x.jpg")!))
        XCTAssertFalse(InstagramFilter.isMediaHost(URL(string: "https://ytimg.com.evil.example/x.jpg")!))
    }

    /// Sound in the background: the audio session plays on, and the app declares background audio.
    func testTheAppMayPlaySoundInTheBackground() throws {
        XCTAssertEqual(AVAudioSession.sharedInstance().category, .playback)
        let modes = try XCTUnwrap(Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String])
        XCTAssertTrue(modes.contains("audio"))
        let orientations = try XCTUnwrap(Bundle.main.object(forInfoDictionaryKey: "UISupportedInterfaceOrientations") as? [String])
        XCTAssertTrue(orientations.contains("UIInterfaceOrientationLandscapeLeft") && orientations.contains("UIInterfaceOrientationLandscapeRight"), "full screen turns sideways")
    }

    /// In the app's own web view, on a page shaped like YouTube's search page: a sexual tile goes (blank in place), an
    /// ordinary one stays; the Shorts shelf and the Shorts tab go; YouTube's Incognito and its clear-history controls
    /// go, its other menu rows stay; YouTube never hears that the page is hidden; and no Restricted Mode cookie is set.
    func testThePageInTheApp() async throws {
        let vc = try app()
        let web = try page(in: vc)
        let tile = { (id: String, title: String, channel: String) in
            """
            <ytm-video-with-context-renderer id="\(id)" class="item"><ytm-media-item><a href="/watch?v=\(id)" class="media-item-thumbnail-container"><ytm-thumbnail-cover><img alt="" style="width:360px;height:202px"></ytm-thumbnail-cover></a>
            <div class="media-item-details"><div class="media-channel"><a href="/@\(channel.replacingOccurrences(of: " ", with: ""))" aria-label="Go to channel \(channel)"><img alt="Go to channel \(channel)"></a></div>
            <div class="media-item-info"><div class="media-item-metadata"><a href="/watch?v=\(id)"><h3 class="media-item-headline"><span class="ytAttributedStringHost">\(title)</span></h3>
            <ytm-badge-and-byline-renderer><span class="ytmBadgeAndBylineRendererItemByline"><span>\(channel)</span></span><span>461K views</span></ytm-badge-and-byline-renderer></a></div></div></div></ytm-media-item></ytm-video-with-context-renderer>
            """
        }
        let html = """
        <ytm-app><ytm-search><ytm-section-list-renderer><lazy-list><ytm-item-section-renderer>
        \(tile("fuzz", "Death By Audio - Fuzz War Demo", "Death By Audio"))
        \(tile("latex", "Latex catsuit try on", "Shiny Looks"))
        \(tile("asmr", "ASMR tapping and scratching for sleep", "Quiet Sounds"))
        <grid-shelf-view-model id="shorts"><ytm-shorts-lockup-view-model><a href="/shorts/2H1Xx-nfFpE" class="reel-item-endpoint"><h3><span>Behringer Super Fuzz</span></h3></a></ytm-shorts-lockup-view-model></grid-shelf-view-model>
        </ytm-item-section-renderer></lazy-list></ytm-section-list-renderer></ytm-search>
        <div id="menu" role="dialog">
          <ytm-menu-service-item-renderer id="incog"><button>Turn on Incognito</button></ytm-menu-service-item-renderer>
          <ytm-menu-service-item-renderer id="clear"><button>Clear all watch history</button></ytm-menu-service-item-renderer>
          <ytm-menu-service-item-renderer id="pause"><button>Pause watch history</button></ytm-menu-service-item-renderer>
          <ytm-menu-service-item-renderer id="settings"><button>Settings</button></ytm-menu-service-item-renderer>
        </div>
        <ytm-pivot-bar-renderer role="tablist">
          <ytm-pivot-bar-item-renderer id="tabhome"><div role="tab" class="pivot-bar-item-tab pivot-w2w"><span>Home</span></div></ytm-pivot-bar-item-renderer>
          <ytm-pivot-bar-item-renderer id="tabshorts"><div role="tab" class="pivot-bar-item-tab pivot-shorts"><span>Shorts</span></div></ytm-pivot-bar-item-renderer>
          <ytm-pivot-bar-item-renderer id="tabyou"><div role="tab" class="pivot-bar-item-tab pivot-you"><span>You</span></div></ytm-pivot-bar-item-renderer>
        </ytm-pivot-bar-renderer></ytm-app>
        """
        try await idle(web)
        web.loadHTMLString(html, baseURL: URL(string: "https://m.youtube.com/results?search_query=fuzz+pedal+demo")!)
        let shown = { (id: String) in "(e => !e ? 'missing' : (getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden') ? 'gone' : 'shown')(document.getElementById('\(id)'))" }
        let ids = ["fuzz", "latex", "asmr", "shorts", "tabhome", "tabshorts", "tabyou", "incog", "clear", "pause", "settings"]
        let js = "[" + ids.map { "'\($0):' + " + shown($0) }.joined(separator: ", ") + "].join(' ')"
        let want = "fuzz:shown latex:gone asmr:shown shorts:gone tabhome:shown tabshorts:gone tabyou:shown incog:gone clear:gone pause:gone settings:shown"
        let state = await wait(web, for: js, equal: want, tries: 80)
        XCTAssertEqual(state, want)
        // The tile that went keeps its box (YouTube's list exactly as YouTube laid it out).
        let height = try await web.evaluateJavaScript("document.getElementById('latex').getBoundingClientRect().height") as? Double
        XCTAssertGreaterThan(height ?? 0, 100)
        // YouTube's own scripts (the page's world) never hear the page is hidden; the app's resume hook is there.
        let visible = try await web.evaluateJavaScript("document.hidden + ' ' + document.visibilityState + ' ' + typeof window.__ytBg.resume") as? String
        XCTAssertEqual(visible, "false visible function")
        // No Restricted Mode: the Browser's PREF cookie (f2=8000000) is never set here.
        let cookies = await web.configuration.websiteDataStore.httpCookieStore.allCookies()
        XCTAssertFalse(cookies.contains { $0.name == "PREF" && $0.value.contains("f2=8000000") }, "no Restricted Mode in the YouTube app")
    }

    /// The resume hook: a video noted as playing when the app leaves is played again when it pauses while the app goes;
    /// once the app is back a pause stays a pause; a video that was not playing is never started.
    func testTheResumeHookInThePage() async throws {
        let vc = try app()
        let web = try page(in: vc)
        try await idle(web)
        // A stand-in for a video: the hook needs only paused/ended/readyState/play().
        web.loadHTMLString("<p id='x'>x</p>", baseURL: URL(string: "https://m.youtube.com/watch?v=VTKotmKqG4c")!)
        let ready = await wait(web, for: "typeof window.__ytBg + ' ' + !!document.getElementById('x')", equal: "object true")
        XCTAssertEqual(ready, "object true")
        let setup = """
        (() => { const v = document.createElement('video'); document.body.appendChild(v);
          let paused = false, plays = 0;
          Object.defineProperty(v, 'paused', { get: () => paused }); Object.defineProperty(v, 'readyState', { get: () => 4 });
          v.play = () => { plays++; paused = false; return Promise.resolve(); };
          window.__fake = { pause: () => { paused = true; v.dispatchEvent(new Event('pause')); }, quiet: () => { paused = true; }, paused: () => paused, plays: () => plays };
          return 'ok'; })()
        """
        _ = try await web.evaluateJavaScript(setup)
        let js = """
        (() => { const f = window.__fake, b = window.__ytBg, out = [];
          out.push(b.leaving());
          f.pause(); out.push(f.paused() ? 'paused' : 'played');
          out.push(b.resume());
          f.quiet(); out.push(b.resume());
          b.back();
          f.pause(); out.push(f.paused() ? 'paused' : 'played');
          out.push(b.resume());
          out.push(b.leaving());
          return out.join(' ') + ' plays:' + f.plays(); })()
        """
        let r = try await web.evaluateJavaScript(js) as? String
        XCTAssertEqual(r, "kept played playing asked paused none none plays:2",
                       "the video playing as the app leaves is played again when WebKit pauses it; once the app is back a pause stays; nothing is started that was not playing")
    }

    /// A search YouTube's page makes by changing its own address (as m.youtube.com does) is in History, the list the
    /// feed sends to the mini PC; one with a matched word is stopped on arrival and in History as stopped.
    func testSearchesGoInHistory() async throws {
        let vc = try app()
        let web = try page(in: vc)
        try await idle(web)
        web.loadHTMLString("<title>YouTube</title><p id='ythome'>home</p>", baseURL: URL(string: "https://m.youtube.com/")!)
        // This page, not the one before it (its address is empty until it commits).
        let ready = await wait(web, for: "location.href + ' ' + !!document.getElementById('ythome')", equal: "https://m.youtube.com/ true")
        XCTAssertEqual(ready, "https://m.youtube.com/ true")
        let plain = "ytapp test \(Int.random(in: 1000...9999)) pedal"
        _ = try await web.evaluateJavaScript("history.pushState({}, '', '/results?search_query=' + encodeURIComponent('\(plain)')); document.title = '\(plain) - YouTube'; 1")
        var found = false
        for _ in 0..<40 where !found {
            try await Task.sleep(nanoseconds: 250_000_000)
            found = HistoryStore.shared.search(plain).contains { !$0.failed && $0.url.contains("/results?search_query=") }
        }
        XCTAssertTrue(found, "an ordinary search is in History")
        let tag = Int.random(in: 1000...9999)
        _ = try await web.evaluateJavaScript("history.pushState({}, '', '/results?search_query=bikini+haul+\(tag)'); 1")
        var stopped = false
        for _ in 0..<40 where !stopped {
            try await Task.sleep(nanoseconds: 250_000_000)
            stopped = HistoryStore.shared.search("bikini+haul+\(tag)").contains { $0.blocked == true }
        }
        XCTAssertTrue(stopped, "a matched search is in History as stopped")
    }

    /// The menu in both appearances, with its screenshots kept for review (the run's youtube-review artifact):
    /// Picture in picture, Share and Reload, nothing that clears or hides History.
    func testTheMenuInBothAppearances() async throws {
        let vc = try app()
        let window = try XCTUnwrap(vc.view.window)
        let web = try page(in: vc)
        let animations = UIView.areAnimationsEnabled
        UIView.setAnimationsEnabled(false)
        defer { window.overrideUserInterfaceStyle = .unspecified; UIView.setAnimationsEnabled(animations) }
        func shot(_ name: String) {
            let a = XCTAttachment(image: UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) })
            a.name = name; a.lifetime = .keepAlways; add(a)
        }
        try await idle(web)
        web.loadHTMLString("<meta name=viewport content='width=device-width'><style>body{margin:0;font:15px -apple-system;background:#0f0f0f;color:#f1f1f1}@media (prefers-color-scheme: light){body{background:#fff;color:#0f0f0f}}header,nav{height:48px;display:flex;align-items:center;padding:0 12px}nav{position:fixed;bottom:0;left:0;right:0;justify-content:space-around;border-top:1px solid #8884}</style><header id='top'>YouTube</header><p style='padding:12px'>A page standing in for YouTube's</p><nav><span>Home</span><span>Subscriptions</span><span>You</span></nav>", baseURL: URL(string: "https://m.youtube.com/")!)
        _ = await wait(web, for: "!!document.getElementById('top') + ''", equal: "true")
        for style in [UIUserInterfaceStyle.light, .dark] {
            let theme = style == .dark ? "dark" : "light"
            window.overrideUserInterfaceStyle = style
            try await Task.sleep(nanoseconds: 2_000_000_000) // the strips follow the page's colours every 1.5 s
            vc.view.layoutIfNeeded()
            shot("Page-\(theme)")
            vc.showInstagramMenu()
            for _ in 0..<60 where vc.presentedViewController?.view.window == nil { try await Task.sleep(nanoseconds: 50_000_000) }
            let nav = try XCTUnwrap(vc.presentedViewController as? UINavigationController)
            let menu = try XCTUnwrap(nav.topViewController as? SiteMenuViewController)
            for _ in 0..<40 where nav.isBeingPresented || nav.transitionCoordinator != nil { try await Task.sleep(nanoseconds: 50_000_000) }
            menu.view.layoutIfNeeded()
            XCTAssertEqual(menu.traitCollection.userInterfaceStyle, style)
            var titles: [String] = []
            for section in 0..<menu.numberOfSections(in: menu.tableView) {
                for row in 0..<menu.tableView(menu.tableView, numberOfRowsInSection: section) {
                    let cell = menu.tableView(menu.tableView, cellForRowAt: IndexPath(row: row, section: section))
                    if let t = (cell.contentConfiguration as? UIListContentConfiguration)?.text ?? cell.textLabel?.text { titles.append(t) }
                }
            }
            for want in ["Picture in picture", "Share", "Reload"] { XCTAssertTrue(titles.contains(want), "\(want) in \(titles)") }
            XCTAssertEqual(titles.sorted(), ["Picture in picture", "Reload", "Share"], "the YouTube app's own items and no other")
            let said = ([menu.title ?? "", nav.title ?? ""] + titles + (menu.tableView.tableHeaderView?.subviews ?? []).compactMap { ($0 as? UILabel)?.text }).joined(separator: " ").lowercased()
            for other in ["instagram", "facebook", "reddit", "browser", "filter"] { XCTAssertFalse(said.contains(other), "\(other) in the YouTube app's menu: \(said)") }
            XCTAssertFalse(titles.contains { $0.lowercased().contains("clear") || $0.lowercased().contains("history") || $0.lowercased().contains("private") }, "\(titles)")
            shot("Menu-\(theme)")
            await withCheckedContinuation { done in vc.dismiss(animated: false) { done.resume() } }
        }
    }

    /// The attempt lock works here as in the other apps: in its hour the sound plays and no picture is drawn; after it the
    /// page is as it was.
    func testTheHourIsSoundOnly() async throws {
        let web = try page(in: try app())
        defer { AttemptLock.shared.resetForTests() }
        try await idle(web)
        let until = ISO8601DateFormatter().string(from: Date().addingTimeInterval(1800))
        let answer = try JSONSerialization.data(withJSONObject: ["locked": true, "until": until, "count": 0, "limit": 3, "dwellSec": 20])
        AttemptLock.shared.take(AttemptLock.parse(answer))
        let pic = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><rect width='20' height='20' fill='red'/></svg>"
        web.loadHTMLString("<h1 id='h'>Fuzz pedal demo</h1><img id='i' src=\"\(pic)\" width='200' height='100'><video id='v' width='200' height='100'></video>", baseURL: URL(string: "https://m.youtube.com/")!)
        let js = "[document.documentElement.getAttribute('data-attempt-lock'), getComputedStyle(document.getElementById('i')).visibility, getComputedStyle(document.getElementById('v')).opacity, getComputedStyle(document.getElementById('v')).display !== 'none', getComputedStyle(document.getElementById('h')).visibility].join('|')"
        let state = await wait(web, for: js, equal: "audio|hidden|0|true|visible")
        XCTAssertEqual(state, "audio|hidden|0|true|visible")
        AttemptLock.shared.resetForTests()
        let after = await wait(web, for: "document.documentElement.hasAttribute('data-attempt-lock') + ''", equal: "false")
        XCTAssertEqual(after, "false")
    }

    func testThePageKeepsToTheSafeAreaAndNoMenuButton() throws {
        let vc = try app()
        vc.view.layoutIfNeeded()
        let web = try page(in: vc)
        let frame = web.convert(web.bounds, to: vc.view)
        XCTAssertEqual(frame.minY, vc.view.safeAreaInsets.top, accuracy: 0.5)
        XCTAssertEqual(frame.maxY, vc.view.bounds.height - vc.view.safeAreaInsets.bottom, accuracy: 0.5)
        func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
        XCTAssertFalse(all(vc.view).contains { $0.accessibilityIdentifier == "site-menu" }, "no corner button: the menu is a two-finger tap only")
    }
}
