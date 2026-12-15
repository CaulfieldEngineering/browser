import Foundation
import WebKit

// SafeSearch that cannot be got around. On its own, only the address bar's search carries SafeSearch (DuckDuckGo
// kp=1): a search typed on google.com or bing.com, a DuckDuckGo search with kp=-2 or SafeSearch off in its settings,
// &safe=off, a bang (!g) or any other engine goes out without it. So, on every page load, main frame or not, Back and
// Forward included:
//   - Google (every country domain), Bing, DuckDuckGo and Brave Search: SafeSearch is written into the address
//     (safe=active, adlt=strict, kp=1, safesearch=strict); an address that turns it off is rewritten, never loaded.
//   - Every other search engine is off: SafeSearch cannot be forced or checked there.
//   - Answer engines and picture makers that show pictures, cached, translated, archived and proxied copies of pages,
//     picture hosts' own pages, and video sites other than YouTube are off.
//   - Google's verticals other than web and news (shopping, AI Mode and the like) are off, as image search already was.
// The same is refused on the network (content rules below), so a request a page makes without navigating cannot turn
// SafeSearch off either. Pictures and video that still reach a page are judged by the page guard (web-guard.js).
enum SafeSearch {
    static let engineTitle = "This search engine is off here"
    static let engineReason = "Search with the address bar, Google, Bing or DuckDuckGo. SafeSearch is always on."
    static let copyTitle = "Copies of pages are off here"
    static let copyReason = "Cached, translated, archived and proxied pages are not opened in this browser."
    static let aiTitle = "This site is off here"
    static let aiReason = "Sites that answer or make pictures are not opened in this browser."
    static let pictureTitle = "Picture sites are off here"
    static let pictureReason = "Pictures still show inside ordinary pages once they are checked."
    static let videoTitle = "This video site is off here"
    static let videoReason = "Videos still play inside ordinary pages and on YouTube, checked as they play."

    private static func hostOf(_ url: URL) -> String? {
        guard let s = url.scheme?.lowercased(), s == "http" || s == "https", var h = url.host?.lowercased() else { return nil }
        while h.hasSuffix(".") { h.removeLast() }
        return h
    }
    private static func on(_ host: String, _ domain: String) -> Bool { host == domain || host.hasSuffix("." + domain) }
    private static func onAny(_ host: String, _ list: [String]) -> Bool { list.contains { on(host, $0) } }
    private static func query(_ url: URL) -> [String: String] {
        var q: [String: String] = [:]
        for item in URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? [] { q[item.name.lowercased()] = (item.value ?? "").lowercased() }
        return q
    }

    /// google.com, google.co.uk, www.google.de ... (not googleusercontent.com, not mail.google.com).
    static func isGoogleSearchHost(_ host: String) -> Bool {
        let parts = host.split(separator: ".").map(String.init)
        guard let i = parts.firstIndex(of: "google") else { return false }
        let before = parts[..<i]
        let after = parts[(i + 1)...]
        guard !after.isEmpty, after.count <= 2, after.allSatisfy({ $0.count <= 3 }) else { return false } // .com .co.uk .de
        return before.isEmpty || (before.count == 1 && ["www", "m", "ipv4", "ipv6", "encrypted", "www2", "news"].contains(before[before.startIndex]))
    }
    static func isBing(_ host: String) -> Bool { on(host, "bing.com") }
    static func isDuckDuckGo(_ host: String) -> Bool { on(host, "duckduckgo.com") || host.hasSuffix(".duckduckgo.onion") }
    static func isBrave(_ host: String) -> Bool { host == "search.brave.com" }

    // ---- the address, rewritten ----------------------------------------------------------------------------------

    /// The same address with SafeSearch forced, or nil when it already is (or this is not a search engine's page).
    static func enforce(_ url: URL) -> URL? {
        guard let host = hostOf(url), var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        let path = url.path.lowercased()
        var items = parts.queryItems ?? []
        func force(_ name: String, _ value: String, drop: [String] = []) -> URL? {
            let wrong = items.contains { ($0.name.lowercased() == name && $0.value != value) || drop.contains($0.name.lowercased()) }
            let count = items.filter { $0.name.lowercased() == name }.count
            if !wrong && count == 1 { return nil }
            items.removeAll { $0.name.lowercased() == name || drop.contains($0.name.lowercased()) }
            items.append(URLQueryItem(name: name, value: value))
            parts.queryItems = items
            return parts.url
        }
        if isGoogleSearchHost(host) {
            // Every page of Google's search (results, the home page, the "complete" suggestions); not maps, mail, docs.
            guard path == "" || path == "/" || path.hasPrefix("/search") || path.hasPrefix("/webhp") || path.hasPrefix("/complete") else { return nil }
            return force("safe", "active", drop: ["safeui"])
        }
        if isBing(host) {
            guard path == "" || path == "/" || path.hasPrefix("/search") || path.hasPrefix("/news") || path.hasPrefix("/shop") else { return nil }
            return force("adlt", "strict")
        }
        if isDuckDuckGo(host) {
            // Every DuckDuckGo page that searches: duckduckgo.com, html. and lite. (and their POST forms, see isUnsafeForm).
            guard !host.hasPrefix("links.") && !host.hasPrefix("external-content.") && !host.hasPrefix("improving.") else { return nil }
            return force("kp", "1")
        }
        if isBrave(host) {
            guard path.hasPrefix("/search") || path.hasPrefix("/news") || path == "" || path == "/" else { return nil }
            return force("safesearch", "strict")
        }
        return nil
    }

    /// A search sent as a form POST, whose words cannot be read here (WebKit gives no body for a page's form): it goes
    /// no further. DuckDuckGo's html. and lite. pages search that way; the address bar and the GET forms still work.
    static func isUnsafeForm(_ request: URLRequest) -> Bool {
        guard (request.httpMethod ?? "GET").uppercased() == "POST", let url = request.url, let host = hostOf(url) else { return false }
        return isDuckDuckGo(host) || isGoogleSearchHost(host) || isBing(host) || isBrave(host)
    }

    // ---- what does not open ----------------------------------------------------------------------------------------
    // The sites themselves are not in this public repo: SiteLists.swift, scripts/site-lists.mjs.

    /// Search engines where SafeSearch cannot be forced or checked (their own domain, any page).
    static let otherEngines = SiteLists.hosts("otherEngines")
    /// Answer engines and AI chats that show pictures or make them, and companion apps. Not Claude, never, and not
    /// ChatGPT or Gemini: pictures there are judged on the page like anywhere.
    static let aiSites = SiteLists.hosts("aiSites")
    /// Copies of pages from elsewhere: caches, translators that proxy, archives, AMP caches, web proxies.
    static let copySites = SiteLists.hosts("copySites")
    /// Pages written on the spot (code playgrounds): any page at all, with no guard it cannot switch off.
    static let playgrounds = SiteLists.hosts("playgrounds")
    static let playgroundTitle = "Code playgrounds are off here"
    static let playgroundReason = "Pages written on the spot are not opened in this browser."

    static func isYouTube(_ url: URL) -> Bool {
        guard let h = hostOf(url) else { return false }
        return on(h, "youtube.com") || h == "youtu.be" || on(h, "youtube-nocookie.com")
    }
    /// YouTube's Restricted Mode is its PREF cookie's f2=8000000 (the switch YouTube's own settings write). Set for
    /// .youtube.com before every YouTube page; YouTube keeps the rest of its preferences in other cookies.
    static func restrictYouTube(_ store: WKWebsiteDataStore) {
        guard let cookie = HTTPCookie(properties: [.domain: ".youtube.com", .path: "/", .name: "PREF", .value: "f2=8000000",
                                                   .secure: "TRUE", .expires: Date().addingTimeInterval(400 * 86400)]) else { return }
        store.httpCookieStore.setCookie(cookie)
    }

    /// Picture hosts' own pages (their pictures inside ordinary pages are judged like any other).
    static let pictureSites = SiteLists.hosts("pictureSites")
    /// Video sites that are not YouTube (Vimeo's player inside other pages stays).
    static let videoSites = SiteLists.hosts("videoSites")
    /// Video players that live inside ordinary pages (a shop's product video, a news clip): not sites to browse.
    static let videoPlayers = ["player.vimeo.com", "fast.wistia.net", "fast.wistia.com", "players.brightcove.net", "cdn.jwplayer.com", "content.jwplatform.com"]

    private static func listed(_ url: URL, _ host: String, _ list: [String]) -> Bool {
        let path = url.path.lowercased()
        return list.contains { entry in
            if let cut = entry.firstIndex(of: "/") {
                let h = String(entry[..<cut]), p = String(entry[cut...])
                return on(host, h) && (path == p || path.hasPrefix(p + "/"))
            }
            return on(host, entry)
        }
    }

    /// A web proxy by its name: a host with "proxy" or "unblock" in one of its labels (proxysite, croxyproxy ...).
    static func looksLikeProxy(_ host: String) -> Bool {
        let labels = host.split(separator: ".").dropLast().map(String.init)
        return labels.contains { $0.contains("proxy") || $0.contains("unblock") || $0.hasPrefix("hidemy") }
    }

    /// Why this address does not open, or nil. For pages (main frames and frames inside pages).
    static func blocked(_ url: URL) -> (title: String, reason: String)? {
        guard let host = hostOf(url) else { return nil }
        let path = url.path.lowercased()
        let q = query(url)
        if isGoogleSearchHost(host) {
            // Web and news only: shopping (udm=28, tbm=shop), AI Mode (udm=50), and every other vertical are off.
            // Image and video search are SearchBlock's, with its own words.
            if let udm = q["udm"], !udm.isEmpty, !["14", "12"].contains(udm), !["2", "7"].contains(udm) { return (engineTitle, "Only web and news search are open here. SafeSearch is always on.") }
            if let tbm = q["tbm"], !tbm.isEmpty, !["nws", "isch", "vid"].contains(tbm) { return (engineTitle, "Only web and news search are open here. SafeSearch is always on.") }
            if path.hasPrefix("/amp/") || path.hasPrefix("/translate") { return (copyTitle, copyReason) }
            if path.hasPrefix("/shopping") || path.hasPrefix("/aimode") { return (engineTitle, "Only web and news search are open here. SafeSearch is always on.") }
        }
        if isBing(host) && (path.hasPrefix("/chat") || path.hasPrefix("/copilot") || path.hasPrefix("/create") || path.hasPrefix("/shop")) { return (aiTitle, aiReason) }
        if listed(url, host, copySites) || looksLikeProxy(host) { return (copyTitle, copyReason) }
        if listed(url, host, aiSites) { return (aiTitle, aiReason) }
        if listed(url, host, playgrounds) { return (playgroundTitle, playgroundReason) }
        if listed(url, host, otherEngines) && !isBing(host) { return (engineTitle, engineReason) }
        if listed(url, host, videoPlayers) { return nil }
        if listed(url, host, videoSites) { return (videoTitle, videoReason) }
        if listed(url, host, pictureSites) { return (pictureTitle, pictureReason) }
        return nil
    }

    // ---- on the network ----------------------------------------------------------------------------------------------

    /// Requests that would turn SafeSearch off or reach what does not open, whatever makes them (a page's own fetch, a
    /// frame, a script). WebKit content rules: no alternation, so one rule per pattern.
    static let rules: String = {
        // A host and what may follow it: "^https?://[^/]*google\.[^/]*/..." style, no alternation and no groups.
        func rule(_ filter: String, document: Bool = false) -> String {
            let json = filter.replacingOccurrences(of: "\\", with: "\\\\")
            return "{\"trigger\":{\"url-filter\":\"" + json + "\"" + (document ? ",\"resource-type\":[\"document\"]" : "") + "},\"action\":{\"type\":\"block\"}}"
        }
        var r: [String] = []
        // SafeSearch turned off in the address of any request
        for v in ["off", "images", "inactive", "0"] { r.append(rule(#"^https?://[^/]*google\.[^/]*/.*[?&]safe="# + v)) }
        for v in ["off", "moderate"] { r.append(rule(#"^https?://[^/]*bing\.com/.*[?&]adlt="# + v)) }
        r.append(rule(#"^https?://[^/]*duckduckgo\.com/.*[?&]kp=-"#))
        r.append(rule(#"^https?://[^/]*duckduckgo\.com/.*[?&]p=-[12]"#))
        for v in ["off", "moderate"] { r.append(rule(#"^https?://search\.brave\.com/.*[?&]safesearch="# + v)) }
        // Google's shopping and AI Mode verticals, as image search
        for v in ["udm=28", "udm=50", "tbm=shop"] { r.append(rule(#"^https?://[^/]*google\.[^/]*/search\?.*"# + v)) }
        // Whole sites, their pages and frames (their pictures inside other pages are judged there)
        func site(_ entry: String, every: Bool = false) -> [String] {
            let parts = entry.split(separator: "/", maxSplits: 1).map(String.init)
            let host = parts[0].replacingOccurrences(of: ".", with: #"\."#)
            let path = parts.count > 1 ? "/" + parts[1].replacingOccurrences(of: ".", with: #"\."#) : "[/:?]"
            return [rule("^https?://" + host + path, document: !every), rule(#"^https?://[^/]*\."# + host + path, document: !every)]
        }
        for e in copySites + aiSites + videoSites + otherEngines + playgrounds { r += site(e) }
        // The players that live inside ordinary pages stay (Vimeo's player under vimeo.com, which is off as a site)
        for e in videoPlayers {
            let h = e.replacingOccurrences(of: ".", with: #"\."#)
            r.append(#"{"trigger":{"url-filter":"^https?://"# + h.replacingOccurrences(of: "\\", with: "\\\\") + #"[/:?]"},"action":{"type":"ignore-previous-rules"}}"#)
        }
        // Copies of pages are refused whole, every request, not only their pages.
        for e in SiteLists.hosts("copyWhole") { r += site(e, every: true) }
        return "[" + r.joined(separator: ",\n") + "]"
    }()

    private static var compiled: WKContentRuleList?
    private static var waiting: [(WKContentRuleList?) -> Void] = []

    static func prepare(_ completion: @escaping (WKContentRuleList?) -> Void) {
        if let compiled { completion(compiled); return }
        waiting.append(completion)
        guard waiting.count == 1 else { return }
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "safe-search-v1", encodedContentRuleList: rules) { result, error in
            if let error { NSLog("SafeSearch rules: \(error)") }
            DispatchQueue.main.async {
                compiled = result
                let callbacks = waiting
                waiting.removeAll()
                callbacks.forEach { $0(result) }
            }
        }
    }

    static func attach(to web: WKWebView) {
        prepare { [weak web] rule in
            guard let web, let rule else { return }
            web.configuration.userContentController.add(rule)
        }
    }
}
