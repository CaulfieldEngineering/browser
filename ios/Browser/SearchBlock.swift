import Foundation
import WebKit

// Image and video search are off in this browser, always. There is no switch. Normal web search keeps working.
// Main-frame navigations are stopped in Policy.decide(request:) with the calm blocked page; a search page that switches
// to its image tab without a navigation (DuckDuckGo changes the address with pushState) is caught when the address
// changes; the requests such a page makes for its image results are refused by the content rules below.
enum SearchBlock {
    static let title = "Image search is off here"
    static let reason = "Image and video search are not available in this browser. Web search still works."

    /// True for the image or video vertical of a search engine, reverse image search, and Pinterest search.
    static func isMediaSearch(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              var host = url.host?.lowercased() else { return false }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        if host.hasPrefix("m.") { host.removeFirst(2) }
        let path = url.path.lowercased()
        var query: [String: String] = [:]
        for item in URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? [] {
            query[item.name.lowercased()] = (item.value ?? "").lowercased()
        }
        // Words after # count as well (a page can name its tab there, as Google's older #q=...&tbm=isch did); the
        // address's own value wins where both name it.
        if let fragment = url.fragment, fragment.contains("=") {
            for item in URLComponents(string: "?" + fragment)?.queryItems ?? [] where query[item.name.lowercased()] == nil {
                query[item.name.lowercased()] = (item.value ?? "").lowercased()
            }
        }
        func on(_ domain: String) -> Bool { host == domain || host.hasSuffix("." + domain) }
        func pathStarts(_ prefixes: String...) -> Bool { prefixes.contains { path == $0 || path.hasPrefix($0 + "/") || path.hasPrefix($0 + "?") } }
        let label = host.split(separator: ".").first.map(String.init) ?? host

        // Reverse image search and face search sites: the whole site.
        for site in ["tineye.com", "pimeyes.com", "facecheck.id", "lenso.ai", "search4faces.com", "lens.google.com", "images.google.com"] where on(site) { return true }
        // Google, any country domain (google.com, google.co.uk, google.de ...).
        if host.hasPrefix("images.google.") || host.hasPrefix("video.google.") || host.hasPrefix("lens.google.") { return true }
        if label == "google" || host.contains(".google.") || host.hasPrefix("google.") {
            if pathStarts("/imghp", "/images", "/videohp", "/searchbyimage") { return true }
            if ["isch", "vid"].contains(query["tbm"] ?? "") { return true }
            if ["2", "7"].contains(query["udm"] ?? "") { return true }
            if (query["tbs"] ?? "").contains("sbi") { return true }
        }
        if on("duckduckgo.com") {
            // iar is a third way in to the same tabs.
            if ["ia", "iax", "iar"].contains(where: { ["images", "videos"].contains(query[$0] ?? "") }) { return true }
            if path == "/i.js" || path == "/v.js" { return true }
        }
        if on("bing.com") && pathStarts("/images", "/videos") { return true }
        if host.hasPrefix("images.search.yahoo.") || host.hasPrefix("video.search.yahoo.") { return true }
        if host.contains("search.yahoo.") && pathStarts("/search/images", "/search/video", "/search/videos") { return true }
        if host.hasPrefix("yandex.") || host.contains(".yandex.") {
            if pathStarts("/images", "/video") { return true }
        }
        if on("ecosia.org") && pathStarts("/images", "/videos") { return true }
        if on("search.brave.com") && pathStarts("/images", "/videos") { return true }
        if on("startpage.com") && ["images", "video", "videos"].contains(query["cat"] ?? "") { return true }
        if on("qwant.com") && ["images", "videos"].contains(query["t"] ?? "") { return true }
        if on("mojeek.com") && query["fmt"] == "images" { return true }
        if on("search.aol.com") && pathStarts("/aol/image", "/aol/video") { return true }
        if host == "image.baidu.com" || host == "pic.sogou.com" || host == "video.baidu.com" { return true }
        if (label == "pinterest" || host.contains(".pinterest.") || host.hasPrefix("pinterest.")) && pathStarts("/search") { return true }
        return false
    }

    // ---- what is searched for --------------------------------------------------------------------------------------

    static let termTitle = "That search is off here"
    static let termReason = "Searches for suggestive or adult things do not open in this browser."
    /// General category words, matched as whole words; the names of sites come from the private list (SiteLists.swift).
    private static let ownWords = Set<String>([
        "sexy", "bikini", "bikinis", "lingerie", "thong", "thongs", "swimsuit", "swimsuits", "swimwear", "boudoir", "cleavage",
        "upskirt", "nude", "nudes", "naked", "topless", "braless", "erotic", "erotica", "porn", "porno", "nsfw", "hentai",
        "fetish", "domme", "mistress", "goddess", "joi",
    ])
    /// Matched anywhere inside a word; the widened theme (Joe, 2026-12-17) is the same as rules.js THEME_INSIDE and THEME_WORDS.
    private static let insideWords = ["femdom", "dominatrix", "chastity", "findom", "paypig", "cuckold", "hotwife", "keyholder", "sissif", "forcedfem", "strapon", "ballbust", "facesit", "footjob", "footworship", "footfetish"]
    private static let themeWords: Set<String> = ["domina", "cuck", "cucked", "sph", "flr", "pegging", "keyholding"]
    private static let phrases = ["hot female", "hot females", "hot girl", "hot girls", "hot woman", "hot women",
        "ball busting", "body worship", "cash master", "chastity cage", "cock cage", "edging challenge", "edging game", "edging instructions", "edging session", "face sitting", "feet pics", "feet worship", "female domination", "female led relationship", "female supremacy", "foot fetish", "foot pics", "foot slave", "foot worship", "forced fem", "forced feminization", "hot wife", "humiliation fetish", "humiliation kink", "money slave", "orgasm denial", "pay pig", "ruined orgasm", "sissy training", "slave training", "small penis humiliation", "tease and denial", "tease denial", "verbal humiliation"]
    /// The names search boxes give the words in an address.
    private static let searchKeys: Set<String> = [
        "q", "query", "search_query", "k", "p", "s", "search", "text", "keyword", "keywords", "term", "searchterm", "tags",
        "_nkw", "field-keywords",
    ]

    private static let closedPhrases = Set(phrases.map { $0.replacingOccurrences(of: " ", with: "") })

    /// The words a slip of the keyboard is measured against (SearchWords.slip).
    static var slipTargets: [String] { ["latex"] + ownWords + insideWords + themeWords }

    /// The words as typed, and as they may have been meant (SearchWords.swift).
    static func isSuggestiveText(_ text: String) -> Bool {
        let more = SearchWords.shared
        return listed(text) || more.matches(text) || more.readings(text).contains { listed($0) || more.matches($0, typed: text) }
    }

    private static func listed(_ text: String) -> Bool {
        // latex in any case, inside a word too, except the exact spelling LaTeX (the typesetting system).
        var rest = text[...]
        while let found = rest.range(of: "latex", options: .caseInsensitive) {
            if rest[found] != "LaTeX" { return true }
            rest = rest[found.upperBound...]
        }
        let tokens = text.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber }).map(String.init)
        if tokens.contains(where: { t in ownWords.contains(t) || themeWords.contains(t) || insideWords.contains { t.contains($0) } }) { return true }
        // A phrase run together ("teaseanddenial", "money_slave"): the same words without their spaces.
        let squashed = tokens.joined()
        if tokens.contains(where: { closedPhrases.contains($0) }) { return true }
        if phrases.contains(where: { $0.count > 8 && squashed.contains($0.replacingOccurrences(of: " ", with: "")) }) { return true }
        let joined = " " + tokens.joined(separator: " ") + " "
        return phrases.contains { joined.contains(" " + $0 + " ") }
    }

    /// A search (on an engine or inside any site) whose words are suggestive, or a viewer of Reddit's pages opened on
    /// such a community or on a person's posts. Pages that merely contain these words are the page guard's to judge.
    static func isSuggestiveSearch(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let host = url.host?.lowercased() else { return false }
        for item in URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? [] where searchKeys.contains(item.name.lowercased()) {
            if isSuggestiveText((item.value ?? "").replacingOccurrences(of: "+", with: " ")) { return true }
        }
        let parts = url.path.split(separator: "/").map(String.init)
        if let i = parts.firstIndex(where: { $0.lowercased() == "search" }), parts[(i + 1)...].contains(where: { isSuggestiveText($0) }) { return true }
        // A hashtag's page (YouTube's /hashtag/<word>) is a search by that word.
        if let i = parts.firstIndex(where: { $0.lowercased() == "hashtag" }), parts[(i + 1)...].contains(where: { isSuggestiveText($0.removingPercentEncoding ?? $0) }) { return true }
        // A YouTube channel's own page (/@name, /c/name, /user/name), by the channel's name.
        if host == "youtube.com" || host.hasSuffix(".youtube.com"), let first = parts.first {
            let name = first.hasPrefix("@") ? String(first.dropFirst()) : ["c", "user"].contains(first.lowercased()) && parts.count > 1 ? parts[1] : ""
            if !name.isEmpty, isSuggestiveText(name.removingPercentEncoding ?? name) { return true }
        }
        if host != "reddit.com" && !host.hasSuffix(".reddit.com"), let first = parts.first?.lowercased(), parts.count > 1 {
            if first == "reddit-user" { return true }
            if first == "r" && isSuggestiveText(parts[1]) { return true }
        }
        return false
    }

    /// Requests a search page makes for image or video results without navigating (fetch, XHR, scripts).
    /// No alternation in WebKit content rule regexes, so one rule per pattern.
    static let rules = """
    [
      {"trigger":{"url-filter":"^https?://[^/]*duckduckgo\\\\.com/[iv]\\\\.js"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://[^/]*duckduckgo\\\\.com/.*[?&]iax?=images"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://[^/]*duckduckgo\\\\.com/.*[?&]iax?=videos"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://[^/]*duckduckgo\\\\.com/.*[?&]iar=images"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://[^/]*duckduckgo\\\\.com/.*[?&]iar=videos"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://[^/]*bing\\\\.com/images/"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://[^/]*bing\\\\.com/videos/"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://[^/]*google\\\\.[^/]*/search\\\\?.*tbm=isch"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://[^/]*google\\\\.[^/]*/search\\\\?.*udm=2"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://lens\\\\.google\\\\.com"},"action":{"type":"block"}}
    ]
    """

    private static var rule: WKContentRuleList?
    private static var waiting: [(WKContentRuleList?) -> Void] = []

    static func prepare(_ completion: @escaping (WKContentRuleList?) -> Void) {
        if let rule { completion(rule); return }
        waiting.append(completion)
        guard waiting.count == 1 else { return }
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "media-search-v1", encodedContentRuleList: rules) { result, _ in
            DispatchQueue.main.async {
                rule = result
                let callbacks = waiting
                waiting.removeAll()
                callbacks.forEach { $0(result) }
            }
        }
    }

    /// Adds the rules to a web view's controller (now, or as soon as they are compiled).
    static func attach(to web: WKWebView) {
        prepare { [weak web] rule in
            guard let web, let rule else { return }
            web.configuration.userContentController.add(rule)
        }
    }
}
