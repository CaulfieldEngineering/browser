import Foundation

// One code base, five apps (Reddit is built and not open: Reddit.swift). The Browser; the Instagram app; the Facebook
// app; and the YouTube app (YouTube.swift), beside the real one. The site apps are the same browser built by the project.yml targets Instagram and Facebook
// (INSTAGRAM_APP, FACEBOOK_APP): one site only, one page at a time, full window, the shared filter (Filter/), several
// accounts, the same History, and the same feed to the mini PC under their own installs.
enum Flavor {
    enum Kind { case browser, instagram, facebook, reddit, youtube }
    #if INSTAGRAM_APP
    static let kind = Kind.instagram
    #elseif FACEBOOK_APP
    static let kind = Kind.facebook
    #elseif REDDIT_APP
    static let kind = Kind.reddit
    #elseif YOUTUBE_APP
    static let kind = Kind.youtube
    #else
    static let kind = Kind.browser
    #endif
    static let isInstagram = kind == .instagram
    static let isFacebook = kind == .facebook
    /// The Reddit app (Reddit.swift): text only, an allow-list of subreddits, built and not open.
    static let isReddit = kind == .reddit
    /// The YouTube app (YouTube.swift): m.youtube.com with the shared YouTube filter, playing on when the app is left.
    static let isYouTube = kind == .youtube
    /// The site apps with the small menu a two-finger tap opens (SiteMenu.swift): Instagram and YouTube.
    static let hasSiteMenu = kind == .instagram || kind == .youtube
    /// One site, full window, no tabs: the Instagram app and the Facebook app.
    static let isSiteApp = kind != .browser

    /// The name in the menu, on the start page and in the feed.
    static let name: String = {
        switch kind {
        case .browser: return "Browser"
        case .instagram: return "Instagram"
        case .facebook: return "Facebook"
        case .reddit: return "Reddit"
        case .youtube: return "YouTube"
        }
    }()
    /// The app the feed reports for (hq-widget server/browser-feed.js; the laptop watch keeps them apart).
    static let feedApp = name.lowercased()
    /// Where this app's builds are published (ios-build.yml): the site apps in folders of the same install page.
    static let installPage = "https://caulfieldengineering.github.io/browser-install/" + (kind == .browser ? "" : feedApp + "/")
    /// Where a site app starts. Instagram: the Following feed, the accounts the user follows in time order. Facebook: Notifications, not the News
    /// Feed. Reddit: the listed subreddits together (RedditRules.home), which opens nothing while the app is not open.
    static let home: URL = isYouTube ? YouTubeApp.home : isReddit ? RedditRules.home : isFacebook ? URL(string: "https://m.facebook.com/notifications/")! : URL(string: "https://www.instagram.com/?variant=following")!

    static func isInstagramHost(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        return host == "instagram.com" || host.hasSuffix(".instagram.com")
    }

    /// Facebook and what it needs to sign in and to message: facebook.com, fb.com and fb.me links, messenger.com.
    static func isFacebookHost(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        return ["facebook.com", "fb.com", "fb.me", "messenger.com"].contains { host == $0 || host.hasSuffix("." + $0) }
    }

    /// A site app's own home: Instagram's feed (any variant), Facebook's Notifications. What a site app opens fresh
    /// when the user comes back after a while (BrowserViewController.cameBack).
    static func isHome(_ url: URL) -> Bool {
        if isReddit { return RedditRules.isHome(url) }
        if isYouTube { return YouTubeApp.isHome(url) }
        if isFacebook { return isFacebookHost(url) && url.path.hasPrefix("/notifications") }
        return isInstagramHost(url) && (url.path.isEmpty || url.path == "/")
    }

    /// The one site a site app opens.
    static func isSiteHost(_ url: URL) -> Bool {
        isYouTube ? YouTubeApp.isHost(url) : isReddit ? RedditRules.isHost(url) : isFacebook ? isFacebookHost(url) : isInstagramHost(url)
    }

    /// Instagram's home feed asked for without a variant ("/"), as the Following feed instead; nil for anything else
    /// (a post, a profile, "/?variant=favorites", another site). Used for every main-frame load in all three apps, so a
    /// launch, a link from another app and a pull to refresh all land on Following.
    static func followingFeed(for url: URL) -> URL? {
        guard isInstagramHost(url), url.path.isEmpty || url.path == "/",
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        // "home" is Instagram's own name for the suggested feed (it goes there after a story closes; seen in the phone
        // feed), so it counts as no variant. Any other variant (favorites, following) is left as it is.
        if parts.queryItems?.contains(where: { $0.name == "variant" && $0.value != "home" }) == true { return nil }
        parts.path = "/"
        parts.queryItems = (parts.queryItems ?? []).filter { $0.name != "variant" } + [URLQueryItem(name: "variant", value: "following")]
        return parts.url
    }

    /// Facebook's Video and Reels tabs (as Instagram's Reels tab and Explore went): /watch, /reel, /reels,
    /// /video and their feed pages, with no video or reel named. A reel or video that is named ("/reel/123",
    /// "/watch/?v=123") is someone's post, not a feed, and is not one of these.
    static func isFacebookVideoTab(_ url: URL) -> Bool {
        var path = url.path.lowercased()
        while path.count > 1, path.hasSuffix("/") { path.removeLast() }
        let parts = path.split(separator: "/").map(String.init)
        guard let first = parts.first, ["watch", "reel", "reels", "video", "videos"].contains(first) else { return false }
        if parts.count == 2, !["feed", "latest", "live", "shows", "saved", "create"].contains(parts[1]) { return false }
        if parts.count > 2 { return false }
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        return !items.contains { ($0.name == "v" || $0.name == "video_id") && !($0.value ?? "").isEmpty }
    }

    /// A reel, named or not: /reel, /reels or /watch anywhere in the path, a reel's share link /share/r/, a reels.
    /// host. A video that is not a reel (/<page>/videos/<id>) is not one.
    static func isFacebookReel(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased(), host == "facebook.com" || host.hasSuffix(".facebook.com") else { return false }
        if host.hasPrefix("reel.") || host.hasPrefix("reels.") { return true }
        let parts = url.path.lowercased().split(separator: "/").map(String.init)
        if parts.first == "watch" || (parts.count >= 2 && parts[0] == "share" && parts[1] == "r") { return true }
        return parts.contains("reel") || parts.contains("reels")
    }

    /// The user's work tools (filter-config.js "work", read from the bundled file so the phone and the page share one
    /// list). A work surface is never sent to Notifications: Ads Manager's and Business Suite's own "/" went there.
    /// Pictures there are still judged by the page filter. The personal feeds can never be on it (rules.js keeps them
    /// out; this only reads the scopes).
    static let workScopes: [(host: String, path: String)] = {
        guard let url = Bundle.main.url(forResource: "filter-config", withExtension: "js", subdirectory: "shared"),
              let src = try? String(contentsOf: url, encoding: .utf8),
              let start = src.range(of: "IGFilterConfig = ")?.upperBound else { return [] }
        var body = String(src[start...]).trimmingCharacters(in: .whitespacesAndNewlines)
        if body.hasSuffix(";") { body.removeLast() }
        guard let data = body.data(using: .utf8),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let work = obj["work"] as? [String: Any], let list = work["surfaces"] as? [String] else { return [] }
        return list.compactMap { raw in
            let s = raw.lowercased()
            guard let cut = s.firstIndex(of: "/") else { return (s, "") }
            var p = String(s[cut...]); while p.hasSuffix("/") { p.removeLast() }
            let h = String(s[..<cut])
            // the same guard as rules.js, in short: a personal-feed host needs a path, and "/" alone is never one
            if p.count < 3 && (h == "*" || ["facebook.com", "instagram.com", "messenger.com"].contains { h == $0 || h.hasSuffix("." + $0) }) { return nil }
            return (h, p)
        }
    }()

    static func isWorkSurface(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        var path = url.path.lowercased(); while path.count > 1, path.hasSuffix("/") { path.removeLast() }
        return workScopes.contains { w in
            (w.host == "*" || host == w.host || host.hasSuffix("." + w.host)) && (w.path.isEmpty || path == w.path || path.hasPrefix(w.path + "/"))
        }
    }

    /// Facebook's home (the News Feed) and its Video and Reels tabs, as Notifications instead; nil for anything else.
    /// In every app. In the Facebook app, every reel too (isFacebookReel). Never a work surface.
    static func facebookHome(for url: URL, reels: Bool = isFacebook) -> URL? {
        if isWorkSurface(url) { return nil }
        guard let host = url.host?.lowercased(), host == "facebook.com" || host.hasSuffix(".facebook.com"),
              ["", "/", "/home.php", "/index.php"].contains(url.path) || isFacebookVideoTab(url) || (reels && isFacebookReel(url)) else { return nil }
        var parts = URLComponents()
        parts.scheme = "https"; parts.host = host; parts.path = "/notifications/"
        return parts.url
    }

    /// Instagram's Explore and what hangs off it (Joe, 2026-11-05: "let's get rid of the explore page"; tightened
    /// 2026-12-17 after the phone's live review saw /explore/ open): /explore/ itself goes to the search field
    /// (/explore/search/, the one way to find an account by name on the phone); tag, place and keyword pages
    /// (/explore/tags/, /explore/locations/, /explore/search/keyword/, /popular/...) and every other page under /explore/
    /// go to the Following feed. /explore/people/ (the suggestions page) and /explore/search/ are left to the page
    /// filter (ig-tidy.js, which does the same for addresses Instagram changes by itself). nil for anything else.
    static func instagramExplore(for url: URL) -> URL? {
        guard isInstagramHost(url) else { return nil }
        var path = url.path.lowercased()
        while path.contains("//") { path = path.replacingOccurrences(of: "//", with: "/") }
        while path.count > 1, path.hasSuffix("/") { path.removeLast() }
        let parts = path.split(separator: "/").map(String.init)
        guard let first = parts.first else { return nil }
        let feed = URL(string: "https://" + (url.host ?? "www.instagram.com") + "/?variant=following")
        if first == "popular" { return feed }
        guard first == "explore" else { return nil }
        if parts.count == 1 { return URL(string: "https://" + (url.host ?? "www.instagram.com") + "/explore/search/") }
        if parts[1] == "people" { return nil }
        if parts[1] == "search" && parts.count == 2 { return nil }
        return feed
    }

    /// Where a main-frame load goes instead, if anywhere (the Following feed, Notifications, the search field).
    static func rewrite(_ url: URL) -> URL? {
        followingFeed(for: url) ?? instagramExplore(for: url) ?? facebookHome(for: url) ?? RedditRules.rewrite(url) ?? (isYouTube ? YouTubeApp.rewrite(url) : nil)
    }
}
