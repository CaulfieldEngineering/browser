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

    /// A page of this test's own on screen: what the test before it still had loading can take its place on a slow Mac,
    /// and then it is loaded again. Says what was there instead.
    private func show(_ html: String, in web: WKWebView, has id: String) async throws {
        var seen = ""
        for _ in 0..<6 {
            web.loadHTMLString(html, baseURL: URL(string: "https://m.youtube.com/")!)
            seen = await wait(web, for: "document.getElementById('\(id)') ? 'here' : location.href + ' ' + document.readyState", equal: "here", tries: 40)
            if seen == "here" { return }
            try await idle(web)
        }
        XCTFail("the test's page is not on screen: \(seen)")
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
        // A channel's page by its name, the search inside a channel, and the same as a link from another app. The name is
        // one of the app's own words.
        let name = SearchBlock.slipTargets.filter { $0.count >= 7 && $0.allSatisfy { ("a"..."z").contains($0) } }.sorted()[0]
        for (n, a) in ["@\(name).club", "@\(name)_club/videos", "c/\(name)-club", "user/\(name)-club", "@someone/search?query=\(name)+club"].map({ "https://m.youtube.com/" + $0 }).enumerated() {
            if case .block = decide(a) {} else { XCTFail("stopped: \(n)") }
            if case .block = decide(YouTubeApp.address(handed: URL(string: a)!)?.absoluteString ?? "") {} else { XCTFail("stopped from another app: \(n)") }
        }
        for a in ["https://m.youtube.com/@jhspedals", "https://m.youtube.com/@deathbyaudioeffects/videos", "https://m.youtube.com/@jhspedals/search?query=fuzz", "https://m.youtube.com/watch?v=VTKotmKqG4c"] { XCTAssertEqual(decide(a), .allow, a) }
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

    /// YouTube's bar and search box, in the shape and styles read live on 2026-12-31, with its own suggestions list.
    private static let bar = """
    <!doctype html><meta name=viewport content='width=device-width,viewport-fit=cover'><meta name=color-scheme content='dark light'>
    <style>body{margin:0;font-family:Roboto,Arial,sans-serif;background:#0f0f0f;color:#f1f1f1}header,[role=listbox]{background:#212121}@media (prefers-color-scheme:light){body{background:#fff;color:#0f0f0f}header,[role=listbox]{background:#fff}}ytm-mobile-topbar-renderer{position:fixed;top:0;left:0;right:0;z-index:4;display:block}header{position:relative;display:flex;height:48px;align-items:center}ytm-home-logo{display:block;width:117px}yt-searchbox{display:block;flex:1;padding:0 16px 0 48px}input{width:100%;font-size:16px;color:inherit;background:transparent;border:0;outline:0}[role=listbox]{position:fixed;top:48px;left:0;right:0}#page{padding:64px 16px}</style>
    <ytm-app><ytm-mobile-topbar-renderer><header class='mobile-topbar-header' data-mode='searching'><yt-searchbox><form action='/results' onsubmit="event.preventDefault(); history.pushState({}, '', '/results?search_query=' + encodeURIComponent(this.search_query.value)); document.getElementById('page').textContent = 'the results'"><input name='search_query' class='yt-searchbox-input'></form><div role='listbox'><div class='ytSuggestionComponentSuggestion'>one of theirs</div></div></yt-searchbox></header></ytm-mobile-topbar-renderer><div id='page'>the page</div></ytm-app>
    """
    private func picture(_ window: UIWindow, _ name: String) {
        let a = XCTAttachment(image: UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) })
        a.name = name; a.lifetime = .keepAlways; add(a)
    }

    /// The app's record behind the list: this app's searches of the last day, stopped ones too and first, newest first;
    /// not another site's, not an address, not one from before.
    func testTheRecentSearchesAreTheAppsOwn() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("recent-\(UUID().uuidString)")
        let store = HistoryStore(directory: dir)
        // The middle of a month: the 1st clears the list everywhere.
        let now = Calendar.current.date(from: DateComponents(year: 2026, month: 12, day: 16, hour: 12))!
        func went(_ minutes: Double, _ url: String, blocked: Bool = false) { var v = Visit(at: now.addingTimeInterval(-minutes * 60), url: url); if blocked { v.failed = true; v.blocked = true }; store.append(v) }
        went(25 * 60, "https://m.youtube.com/results?search_query=older+than+a+day")
        went(90, "https://m.youtube.com/results?search_query=bikini+try+on", blocked: true)
        went(60, "https://m.youtube.com/results?search_query=guitar+pedals")
        went(50, "https://m.youtube.com/watch?v=VTKotmKqG4c")
        went(40, "https://www.google.com/search?q=another+site")
        went(30, "https://m.youtube.com/results?search_query=pool+cue+tips")
        went(10, "https://m.youtube.com/results?search_query=Guitar+Pedals")
        XCTAssertEqual(YouTubePage.recent(store: store, typed: nil, now: now).map(\.query), ["bikini try on", "Guitar Pedals", "pool cue tips"])
    }

    /// The list in the page: the app's own searches at once with the box, none of YouTube's; narrowed as he types; a tap
    /// searches, the arrow fills the box. Pictures kept, dark and light.
    func testTheRecentSearchesInTheBox() async throws {
        let vc = try app()
        let window = try XCTUnwrap(vc.view.window)
        let web = try page(in: vc)
        defer { window.overrideUserInterfaceStyle = .unspecified }
        try await idle(web)
        let tag = "\(Int.random(in: 1000...9999))"
        for (n, words) in ["guitar pedals", "pentatonic scales", "how to solder a jack", "guitar pedal board", "pool cue tips"].enumerated() {
            var parts = URLComponents(string: "https://m.youtube.com/results")!
            parts.queryItems = [URLQueryItem(name: "search_query", value: "\(words) \(tag)")]
            HistoryStore.shared.append(Visit(at: Date().addingTimeInterval(Double(n - 10)), url: parts.url!.absoluteString))
        }
        web.loadHTMLString(Self.bar, baseURL: URL(string: "https://m.youtube.com/")!)
        let mine = "[...document.querySelectorAll('#ytl-recent .q')].map(q => q.textContent).filter(t => t.endsWith(' \(tag)')).map(t => t.slice(0, -5)).join('|')"
        let all = await wait(web, for: mine, equal: "pool cue tips|guitar pedal board|how to solder a jack|pentatonic scales|guitar pedals")
        XCTAssertEqual(all, "pool cue tips|guitar pedal board|how to solder a jack|pentatonic scales|guitar pedals", "newest first")
        let theirs = try await web.evaluateJavaScript("getComputedStyle(document.querySelector('[role=listbox]')).display + ' ' + [...document.querySelectorAll('#ytl-recent button.to')].every(b => b.getBoundingClientRect().width === 48 && b.getBoundingClientRect().height >= 48)") as? String
        XCTAssertEqual(theirs, "none true", "nothing of YouTube's; the arrow's tap area")
        for style in [UIUserInterfaceStyle.dark, .light] {
            window.overrideUserInterfaceStyle = style
            try await Task.sleep(nanoseconds: 2_000_000_000)
            picture(window, "Recent-\(style == .dark ? "dark" : "light")")
        }
        _ = try await web.evaluateJavaScript("(i => { i.value = 'GUITAR'; i.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector('input')); 1")
        let some = await wait(web, for: mine, equal: "guitar pedal board|guitar pedals")
        XCTAssertEqual(some, "guitar pedal board|guitar pedals", "only what holds what is typed")
        _ = try await web.evaluateJavaScript("[...document.querySelectorAll('#ytl-recent > div')].find(d => d.textContent === 'guitar pedals \(tag)').querySelector('.to').click(); 1")
        let filled = try await web.evaluateJavaScript("document.querySelector('input').value + ' ' + location.pathname") as? String
        XCTAssertEqual(filled, "guitar pedals \(tag) /", "the arrow only fills the box")
        _ = try await web.evaluateJavaScript("document.querySelector('#ytl-recent .q').click(); 1")
        let went = await wait(web, for: "location.pathname + decodeURIComponent(location.search)", equal: "/results?search_query=guitar pedals \(tag)")
        XCTAssertEqual(went, "/results?search_query=guitar pedals \(tag)", "a tap searches")
    }

    /// A stopped search: YouTube's bar, "No results", nothing else; its results are never uncovered; Back goes home; it
    /// has no address to share.
    func testAStoppedSearchSaysNoResults() async throws {
        let vc = try app()
        let window = try XCTUnwrap(vc.view.window)
        let web = try page(in: vc)
        defer { window.overrideUserInterfaceStyle = .unspecified }
        try await idle(web)
        web.loadHTMLString(Self.bar, baseURL: URL(string: "https://m.youtube.com/watch?v=VTKotmKqG4c")!)
        let has = "[!!document.querySelector('header'), document.getElementById('ytl-none') ? document.getElementById('ytl-none').textContent : '-', document.getElementById('page').getBoundingClientRect().height > 0, !!document.getElementById('ytl-back') || !!document.querySelector('.mobile-topbar-back-arrow')].join(' ')"
        _ = await wait(web, for: "location.pathname + !!window.webkit", equal: "/watchtrue")
        // YouTube's bar at rest, with its logo.
        _ = try await web.evaluateJavaScript("(h => { h.removeAttribute('data-mode'); h.insertAdjacentHTML('afterbegin', '<ytm-home-logo>YouTube</ytm-home-logo>'); })(document.querySelector('header')); 1")
        _ = try await web.evaluateJavaScript("(f => { f.search_query.value = 'bikini try on'; f.requestSubmit(); })(document.querySelector('form')); 1")
        let state = await wait(web, for: has, equal: "true No results false true")
        XCTAssertEqual(state, "true No results false true", "the bar, the words, no results, the back arrow")
        let blocked = try XCTUnwrap(vc.view.descendants.compactMap { $0 as? BlockedView }.first)
        for _ in 0..<20 where blocked.alpha != 0 { try await Task.sleep(nanoseconds: 100_000_000) }
        XCTAssertTrue(!blocked.isHidden && blocked.alpha == 0 && vc.current.blocked != nil, "still stopped, as before")
        XCTAssertEqual(YouTubeApp.shareAddress(web.url!), YouTubeApp.home)
        for style in [UIUserInterfaceStyle.dark, .light] {
            window.overrideUserInterfaceStyle = style
            try await Task.sleep(nanoseconds: 2_000_000_000)
            picture(window, "NoResults-\(style == .dark ? "dark" : "light")")
        }
        // The search box opens on it (YouTube adds #searching to the address), and stays open.
        _ = try await web.evaluateJavaScript("history.pushState({}, '', location.href + '#searching'); document.querySelector('header').setAttribute('data-mode', 'searching'); document.querySelector('input').focus(); 1")
        try await Task.sleep(nanoseconds: 700_000_000)
        let open = try await web.evaluateJavaScript("(document.activeElement === document.querySelector('input')) + ' ' + !!document.getElementById('ytl-none')") as? String
        XCTAssertEqual(open, "true true")
        XCTAssertTrue(!blocked.isHidden && blocked.alpha == 0)
        _ = try await web.evaluateJavaScript("history.back(); document.querySelector('header').removeAttribute('data-mode'); document.activeElement.blur(); 1")
        try await Task.sleep(nanoseconds: 500_000_000)
        // Reload is stopped as well, and shows the same.
        web.reload()
        try await Task.sleep(nanoseconds: 1_500_000_000)
        let again = try await web.evaluateJavaScript(has) as? String
        XCTAssertEqual(again, "true No results false true", "after a reload")
        // Back: YouTube's home is loaded, and until it is here the results stay covered.
        _ = try await web.evaluateJavaScript("(document.getElementById('ytl-back')).click(); 1")
        try await Task.sleep(nanoseconds: 300_000_000)
        XCTAssertNil(vc.current.blocked)
        let after = try await web.evaluateJavaScript("location.pathname === '/results' ? document.getElementById('page').getBoundingClientRect().height > 0 : false") as? Bool
        XCTAssertEqual(after, false, "the results are never uncovered")
        for _ in 0..<60 where web.url?.path != "/" { try await Task.sleep(nanoseconds: 250_000_000) }
        XCTAssertEqual(web.url?.path, "/", "home")
        try await idle(web)
    }

    /// The back arrow in YouTube's bar: on every page but home, the page before or YouTube's home when there is none.
    func testTheBackArrow() async throws {
        let web = try page(in: try app())
        try await idle(web)
        let header = "<meta name=viewport content='width=device-width,viewport-fit=cover'><style>body{margin:0;background:#0f0f0f;color:#f1f1f1}.mobile-topbar-header{display:flex;height:48px}ytm-home-logo{display:block;width:117px}</style><ytm-mobile-topbar-renderer><header class='mobile-topbar-header'><ytm-home-logo>YouTube</ytm-home-logo><div class='mobile-topbar-header-content non-search-mode'></div></header></ytm-mobile-topbar-renderer><nav id='bar' style='position:fixed;bottom:0;padding-bottom:env(safe-area-inset-bottom)'>bar</nav>"
        try await show(header, in: web, has: "bar")
        let has = "location.pathname + ' ' + !!document.getElementById('ytl-back')"
        let home = await wait(web, for: "location.pathname + ' ' + !!document.getElementById('bar') + ' ' + !!document.getElementById('ytl-back')", equal: "/ true false")
        XCTAssertEqual(home, "/ true false", "no arrow on the home page")
        // A page shorter than the screen: its bottom bar stands on the bottom of the screen all the same.
        let bottom = await wait(web, for: "String(Math.round(document.getElementById('bar').getBoundingClientRect().bottom))", equal: "\(Int(web.bounds.height))")
        XCTAssertEqual(bottom, "\(Int(web.bounds.height))", "the bottom bar")
        XCTAssertEqual(web.convert(web.bounds, to: nil).maxY, web.window?.bounds.maxY)
        // (Home as this page's own entry: the one before it is whatever the last test left.)
        _ = try await web.evaluateJavaScript("history.pushState({}, '', '/'); history.pushState({}, '', '/watch?v=VTKotmKqG4c'); 1")
        let watch = await wait(web, for: has, equal: "/watch true")
        XCTAssertEqual(watch, "/watch true")
        let box = try await web.evaluateJavaScript("(r => [r.left, r.top, r.width, r.height].join(' '))(document.getElementById('ytl-back').getBoundingClientRect())") as? String
        XCTAssertEqual(box, "0 0 44 48", "its tap area")
        XCTAssertTrue(web.canGoBack)
        _ = try await web.evaluateJavaScript("document.getElementById('ytl-back').click(); 1")
        let back = await wait(web, for: has, equal: "/ false")
        XCTAssertEqual(back, "/ false", "the page before")
    }

    /// YouTube's own pages as the app shows them, signed out, for review (Live-*.png in the run's youtube-review
    /// artifact). Pictures only: YouTube's site is not this repository's to assert on.
    func testLivePagesForReview() async throws {
        let vc = try app()
        let window = try XCTUnwrap(vc.view.window)
        let web = try page(in: vc)
        window.overrideUserInterfaceStyle = .dark
        defer { window.overrideUserInterfaceStyle = .unspecified }
        for (name, path) in [("home", "/"), ("results", "/results?search_query=guitar+pedal+demo"), ("watch", "/watch?v=VTKotmKqG4c"), ("channel", "/@JHSPedals")] {
            try await idle(web)
            web.load(URLRequest(url: URL(string: "https://m.youtube.com" + path)!))
            _ = await wait(web, for: "!!document.querySelector('.mobile-topbar-header') + ''", equal: "true", tries: 60)
            try await Task.sleep(nanoseconds: 6_000_000_000)
            let a = XCTAttachment(image: UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) })
            a.name = "Live-\(name)"; a.lifetime = .keepAlways; add(a)
        }
        try await idle(web)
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
        // This page has no bar of YouTube's: its home is opened under the stop, and says "No results" once its bar is there.
        try await idle(web)
        web.loadHTMLString(Self.bar, baseURL: URL(string: "https://m.youtube.com/")!)
        let none = await wait(web, for: "String(!!document.getElementById('ytl-none'))", equal: "true")
        XCTAssertEqual(none, "true", "No results on the page opened under the stop")
        XCTAssertTrue(NoResults.shared.leave())
        try await idle(web)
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
            XCTAssertEqual(titles.sorted(), ["Picture in picture", "Reload", "Share", "Sleep timer"], "the YouTube app's own items and no other")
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
        try await show("<h1 id='h'>Fuzz pedal demo</h1><img id='i' src=\"\(pic)\" width='200' height='100'><video id='v' width='200' height='100'></video>", in: web, has: "i")
        let js = "[document.documentElement.getAttribute('data-attempt-lock'), getComputedStyle(document.getElementById('i')).visibility, getComputedStyle(document.getElementById('v')).opacity, getComputedStyle(document.getElementById('v')).display !== 'none', getComputedStyle(document.getElementById('h')).visibility].join('|')"
        let state = await wait(web, for: js, equal: "audio|hidden|0|true|visible")
        XCTAssertEqual(state, "audio|hidden|0|true|visible")
        AttemptLock.shared.resetForTests()
        let after = await wait(web, for: "document.documentElement.hasAttribute('data-attempt-lock') + ''", equal: "false")
        XCTAssertEqual(after, "false")
    }

    /// The look at the playing video (VideoLook.swift): how much of a video, never one picture; and its script only reads.
    func testTheLookAtAVideoCountsHowMuchOfIt() async throws {
        XCTAssertFalse(VideoLook.isOver(["Sexy": 0.2, "Revealing": 0.3]))
        XCTAssertTrue(VideoLook.isOver(["Sexy": 0.5]))
        XCTAssertTrue(VideoLook.isOver(["Revealing": 0.7]))
        XCTAssertFalse(VideoLook.isReport(over: 1, of: 1), "one shot is not a video")
        XCTAssertFalse(VideoLook.isReport(over: 3, of: 40), "a few shots of a long one")
        XCTAssertTrue(VideoLook.isReport(over: 5, of: 9))
        let web = try page(in: try app())
        try await idle(web)
        web.loadHTMLString("<video id='v' style='width:300px;height:170px'></video>", baseURL: URL(string: "https://m.youtube.com/watch?v=VTKotmKqG4c")!)
        _ = await wait(web, for: "location.pathname", equal: "/watch")
        let none = try await web.evaluateJavaScript("(\(VideoLook.whereScript)) === null")
        XCTAssertEqual(none as? Bool, true, "a video that is not playing is not looked at")
        for word in ["pause(", "play(", "muted", "currentTime =", "style", "postMessage"] { XCTAssertFalse(VideoLook.whereScript.contains(word), word) }
    }

    func testThePageKeepsToTheSafeAreaAndNoMenuButton() throws {
        let vc = try app()
        vc.view.layoutIfNeeded()
        let web = try page(in: vc)
        let frame = web.convert(web.bounds, to: vc.view)
        XCTAssertEqual(frame.minY, vc.view.safeAreaInsets.top, accuracy: 0.5)
        // To the bottom of the screen: YouTube's page keeps its own bars clear of the home indicator (viewport-fit=cover).
        XCTAssertEqual(frame.maxY, vc.view.bounds.height, accuracy: 0.5)
        func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
        XCTAssertFalse(all(vc.view).contains { $0.accessibilityIdentifier == "site-menu" }, "no corner button: the menu is a two-finger tap only")
    }
}

private extension UIView { var descendants: [UIView] { [self] + subviews.flatMap(\.descendants) } }
