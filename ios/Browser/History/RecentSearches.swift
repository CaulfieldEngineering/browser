import UIKit

// The start page's recent searches (Joe, 2026-12-17: "if I start searching for "encouraging" content, it's plastered
// on display"). Every search of the last 24 hours, read from History (HistoryStore: one JSON line per visit, a file per
// month in Application Support, kept across launches and updates; nothing new is kept and nothing is sent anywhere
// new). One plain list that never scrolls: ordinary searches newest first, then the ones the filter's own search words
// match (SearchBlock.isSuggestiveText, the same list that stops them), newest first, always the last rows shown (only as
// many ordinary ones as fit above them). The same words on the same engine are one row at the latest time. Every row
// looks the same; nothing names the split or the 24 hours; nothing hides, dismisses or deletes a search. The served
// switch start.json on the install page ({"recentSearches": false}) turns the list off without a new build.
//
// One list for the phone and the laptop (Joe, 2026-12-17: "are the histories between the laptop and phone shared? they
// should be"; "you don't even have to list the device/browser"; "if I visit a website and its successfully blocked, it
// should still be listed"): the mini PC's merged list of both devices (devices src/recentsearches.mjs, through the HQ
// service with the feed's key; `RemoteSearches`), asked when the page shows and every 30 seconds while it shows, merged
// with this phone's own History at once (so a new search shows straight away; offline, this phone's own). A row is the
// words, or the site of a page that was stopped, and the time; no engine and no device. The same words (or site) once,
// at the latest time. Sorted last as well: what the mini PC marks (a search naming a woman, an adult site).

struct RecentSearch: Equatable {
    let query: String
    let engine: String
    let at: Date
    let url: String
    /// Matched by the filter's search words, or marked by the mini PC; sorted last, shown the same.
    let matched: Bool
    /// A page that was stopped: `query` is its site.
    var site: Bool = false
    /// How many times (each minute once), on either device: shown as "×3" before the time when more than once.
    var count: Int = 1
    var account: String? = nil
}

/// The mini PC's merged list, kept from its last answer.
final class RemoteSearches {
    static let shared = RemoteSearches(fetch: { Feed.shared.fetchSearches($0) })
    struct Row: Equatable { let query: String; let at: Date; let matched: Bool; let site: Bool; var count: Int = 1; var account: String? = nil }

    private(set) var rows: [Row] = []
    /// The mini PC's last clear (the 1st, or the one extra clear): nothing from before it is listed.
    private(set) var since: Date?
    private var lastAsked = Date.distantPast
    private var lastGood = Date.distantPast
    private var asking = false
    private let fetch: (@escaping (Data?) -> Void) -> Void

    init(fetch: @escaping (@escaping (Data?) -> Void) -> Void) { self.fetch = fetch }

    /// The answer's rows: {"searches": [{"query", "at", "matched", "site"}], "since"}.
    static func parse(_ data: Data) -> (rows: [Row], since: Date?)? {
        guard let info = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let list = info["searches"] as? [[String: Any]] else { return nil }
        let rows = list.compactMap { x -> Row? in
            guard let q = x["query"] as? String, !q.isEmpty, let at = (x["at"] as? String).flatMap(Feed.parseDate) else { return nil }
            return Row(query: q, at: at, matched: x["matched"] as? Bool ?? false, site: x["site"] as? Bool ?? false, count: max(1, (x["count"] as? NSNumber)?.intValue ?? 1), account: AccountSearches.handle(x["account"] as? String ?? ""))
        }
        return (rows, (info["since"] as? String).flatMap(Feed.parseDate))
    }

    /// Asks again (at most every 3 seconds); `changed` runs on the main queue when the list is different. A failure keeps
    /// the last answer for five minutes, then the page shows this phone's own only.
    func refresh(_ changed: @escaping () -> Void) {
        guard !asking, Date().timeIntervalSince(lastAsked) > 3 else { return }
        asking = true
        lastAsked = Date()
        fetch { [weak self] data in
            DispatchQueue.main.async {
                guard let self else { return }
                self.asking = false
                let before = (self.rows, self.since)
                if let data, let got = Self.parse(data) {
                    self.rows = got.rows
                    self.since = got.since
                    self.lastGood = Date()
                } else if Date().timeIntervalSince(self.lastGood) > 300 {
                    self.rows = []
                }
                if before.0 != self.rows || before.1 != self.since { changed() }
            }
        }
    }

    /// Tests set the rows by hand.
    func set(_ rows: [Row], since: Date? = nil) { self.rows = rows; self.since = since }
}

enum RecentSearches {
    static let window: TimeInterval = 24 * 60 * 60

    /// The query and the engine's name, if the address is a search.
    static func search(in address: String) -> (query: String, engine: String)? {
        guard let url = URL(string: address), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              var host = url.host?.lowercased() else { return nil }
        for prefix in ["www.", "m.", "mobile."] where host.hasPrefix(prefix) { host.removeFirst(prefix.count) }
        var query: [String: String] = [:]
        for item in URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? [] where query[item.name.lowercased()] == nil {
            query[item.name.lowercased()] = (item.value ?? "").replacingOccurrences(of: "+", with: " ")
        }
        let path = url.path.lowercased()
        let label = host.split(separator: ".").first.map(String.init) ?? host
        func clean(_ s: String?) -> String? {
            let t = (s ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            return t.isEmpty ? nil : t
        }
        func on(_ domain: String) -> Bool { host == domain || host.hasSuffix("." + domain) }

        // DuckDuckGo first: the browser's own search (the address bar searches it, SafeSearch strict), and its own box,
        // html and lite pages.
        if on("duckduckgo.com"), let q = clean(query["q"]) { return (q, "DuckDuckGo") }
        if label == "google" || host.hasPrefix("google.") {
            if path == "/search" || path.hasPrefix("/search/"), let q = clean(query["q"]) { return (q, "Google") }
            return nil
        }
        if on("bing.com"), path.hasPrefix("/search"), let q = clean(query["q"]) { return (q, "Bing") }
        if host.contains("search.yahoo."), let q = clean(query["p"]) { return (q, "Yahoo") }
        if on("search.brave.com"), let q = clean(query["q"]) { return (q, "Brave") }
        if on("ecosia.org"), let q = clean(query["q"]) { return (q, "Ecosia") }
        if on("startpage.com"), let q = clean(query["query"] ?? query["q"]) { return (q, "Startpage") }
        if on("youtube.com"), path == "/results", let q = clean(query["search_query"]) { return (q, "YouTube") }
        // Any other site's own search: a search path, or a search box's usual field name.
        let keys = ["q", "query", "search_query", "search", "keyword", "keywords", "k", "field-keywords", "_nkw", "term", "text"]
        if path.contains("search") || path == "/results" || path == "/s" {
            for key in keys { if let q = clean(query[key]) { return (q, siteName(host)) } }
        }
        return nil
    }

    static func siteName(_ host: String) -> String {
        let parts = host.split(separator: ".")
        let name = parts.count >= 2 ? String(parts[parts.count - 2]) : host
        return name.prefix(1).uppercased() + name.dropFirst()
    }

    /// The site of an address, plainly (no www.).
    static func site(of address: String) -> String? {
        guard var host = URL(string: address)?.host?.lowercased(), !host.isEmpty else { return nil }
        for prefix in ["www.", "www2.", "m."] where host.hasPrefix(prefix) { host.removeFirst(prefix.count) }
        return host
    }

    /// Look-alike tricks read as the same words: width and compatibility forms (NFKC) and invisible characters gone.
    static func fold(_ query: String) -> String {
        let invisible: Set<UInt32> = [0x00AD, 0x034F, 0x061C, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x180E, 0x3164, 0xFEFF, 0xFFA0]
        let kept = query.precomposedStringWithCompatibilityMapping.unicodeScalars.filter { u in
            !(invisible.contains(u.value) || (0x200B...0x200F).contains(u.value) || (0x202A...0x202E).contains(u.value)
              || (0x2060...0x206F).contains(u.value) || (0xFE00...0xFE0F).contains(u.value))
        }
        return String(String.UnicodeScalarView(kept))
    }

    /// Sorted last on this phone: the words or site match the filter's own terms, as typed or folded.
    static func suggestive(_ text: String) -> Bool {
        SearchBlock.isSuggestiveText(text) || SearchBlock.isSuggestiveText(fold(text)) || SearchBlock.isSuggestiveText(leet(text))
    }

    /// Numbers and symbols for letters (s3xy, b1k1ni, p0rn, $ex), read as letters for sorting only.
    static func leet(_ text: String) -> String {
        let map: [Character: Character] = ["0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "l"]
        return String(fold(text).lowercased().map { map[$0] ?? $0 })
    }

    /// The first piece of an address (a query value, a path segment, the fragment) whose words match, decoded and
    /// plain; nil when none does. Works on any site.
    static func matchedWords(in address: String) -> String? {
        guard let c = URLComponents(string: address) else { return nil }
        var parts = (c.queryItems ?? []).compactMap(\.value)
        parts += c.path.split(separator: "/").map { String($0).replacingOccurrences(of: "-", with: " ") }
        if let f = c.fragment { parts += f.split(whereSeparator: { "&=/?".contains($0) }).map { (String($0).removingPercentEncoding ?? String($0)).replacingOccurrences(of: "-", with: " ") } }
        for p in parts {
            let words = p.replacingOccurrences(of: "+", with: " ").replacingOccurrences(of: "_", with: " ").split(whereSeparator: \.isWhitespace).joined(separator: " ")
            if !words.isEmpty, words.count < 300, suggestive(words) { return words }
        }
        return nil
    }

    static func key(_ query: String, site: Bool) -> String {
        (site ? "site:" : "") + fold(query).lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
    private static func rowKey(_ row: RecentSearch) -> String {
        row.account.map { "account:" + $0 } ?? key(row.query, site: row.site)
    }

    /// Every search in the last day, this phone's and the mini PC's, and the sites of pages that were stopped: the
    /// ordinary ones newest first, then the matched ones, newest first. The same words (or site) more than once are one
    /// row, at the latest time, on any engine and either device.
    static func list(store: HistoryStore = .shared, now: Date = Date(), remote: RemoteSearches? = nil, typed: TypedSearches? = .shared, accounts: AccountSearches? = .shared, calendar: Calendar = .current) -> [RecentSearch] {
        // Not from before the last clear: 24 hours, the 1st of the month from midnight, or the mini PC's mark.
        let first = calendar.date(from: calendar.dateComponents([.year, .month], from: now)) ?? .distantPast
        let since = max(now.addingTimeInterval(-window), first, min(remote?.since ?? .distantPast, now))
        var visits: [Visit] = []
        for month in store.months().prefix(2) { visits += store.visits(in: month).filter { $0.at >= since && $0.at <= now.addingTimeInterval(60) } }
        var rows: [RecentSearch] = []
        for v in visits {
            if let s = search(in: v.url) {
                rows.append(RecentSearch(query: s.query, engine: s.engine, at: v.at, url: v.url, matched: suggestive(s.query)))
            } else if let words = matchedWords(in: v.url) {
                // Any other site: a matched word in its address (a query value, the path, the fragment). No list of sites.
                rows.append(RecentSearch(query: words, engine: "", at: v.at, url: v.url, matched: true))
            }
            if v.blocked == true, let site = site(of: v.url) {
                rows.append(RecentSearch(query: site, engine: "", at: v.at, url: "https://\(site)/", matched: suggestive(site), site: true))
            }
        }
        for (q, at, m) in typed?.entries(since: since) ?? [] where at <= now.addingTimeInterval(60) {
            rows.append(RecentSearch(query: q, engine: "", at: at, url: Search.destination(for: q)?.absoluteString ?? "", matched: m || suggestive(q)))
        }
        for (account, at) in accounts?.entries(since: since) ?? [] where at <= now.addingTimeInterval(60) {
            rows.append(RecentSearch(query: "@" + account, engine: "", at: at, url: "https://www.instagram.com/\(account)/", matched: false, account: account))
        }
        // How many times, each minute once: this phone's own, or the mini PC's count (both devices), whichever is more.
        var minutes: [String: Set<Int>] = [:]
        for r in rows { minutes[rowKey(r), default: []].insert(Int(r.at.timeIntervalSince1970 / 60)) }
        var remoteCount: [String: Int] = [:]
        for r in remote?.rows ?? [] where r.at >= since && r.at <= now.addingTimeInterval(60) {
            let url = r.account.map { "https://www.instagram.com/\($0)/" } ?? (r.site ? "https://\(r.query)/" : (Search.destination(for: r.query)?.absoluteString ?? ""))
            rows.append(RecentSearch(query: r.query, engine: "", at: r.at, url: url, matched: r.matched || (r.account == nil && suggestive(r.query)), site: r.site, account: r.account))
            let k = r.account.map { "account:" + $0 } ?? key(r.query, site: r.site)
            remoteCount[k] = max(remoteCount[k] ?? 0, r.count)
        }
        rows.sort { $0.at > $1.at }
        var out: [RecentSearch] = []
        var seen: [String: Int] = [:]
        for r in rows {
            let k = rowKey(r)
            if let i = seen[k] {
                // Already listed at a later time: one row; matched if either says so.
                if r.matched && !out[i].matched { out[i] = RecentSearch(query: out[i].query, engine: out[i].engine, at: out[i].at, url: out[i].url, matched: true, site: out[i].site, count: out[i].count, account: out[i].account ?? r.account) }
                continue
            }
            seen[k] = out.count
            var first = r
            first.count = max(minutes[k]?.count ?? 1, remoteCount[k] ?? 1, 1)
            out.append(first)
        }
        return out.filter { !$0.matched } + out.filter { $0.matched }
    }

    /// "11:40 PM", or "Yesterday 11:40 PM". Always the 12-hour clock; no engine, site or device (Joe, 2026-12-17: "you
    /// don't even have to list the device/browser. Just having them listed is sufficient").
    static func detail(_ s: RecentSearch, now: Date = Date(), calendar: Calendar = .current) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = calendar.timeZone
        f.dateFormat = "h:mm a"
        let day = calendar.isDate(s.at, inSameDayAs: now) ? "" : "Yesterday "
        // More than once: how many times, plainly, before the time ("×3 · 11:32 AM").
        let times = s.count > 1 ? "\u{00D7}\(s.count) \u{00B7} " : ""
        return "\(times)\(day)\(f.string(from: s.at))"
    }
}

/// Explicit profile opens are separate from typed text: only an account content verdict may mark them.
final class AccountSearches {
    static let shared = AccountSearches()
    private let defaults: UserDefaults
    private let key = "accountSearches"
    init(defaults: UserDefaults = .standard) { self.defaults = defaults }
    static func handle(_ value: String) -> String? {
        let s = value.lowercased()
        guard s.range(of: "^[a-z0-9._]{1,30}$", options: .regularExpression) != nil else { return nil }
        let reserved = Set("explore reels reel p tv stories direct accounts about legal developer your_activity emails challenge web graphql api static privacy terms session login signup notifications search create saved settings".split(separator: " ").map(String.init))
        return reserved.contains(s) ? nil : s
    }
    func add(_ value: String, at: Date = Date()) {
        guard let account = Self.handle(value) else { return }
        var all = entries(since: at.addingTimeInterval(-24 * 60 * 60)).filter { $0.0 != account }
        all.append((account, at))
        defaults.set(all.suffix(600).map { ["account": $0.0, "at": $0.1.timeIntervalSince1970] }, forKey: key)
        NotificationCenter.default.post(name: HistoryStore.changed, object: nil)
    }
    func entries(since: Date) -> [(String, Date)] {
        (defaults.array(forKey: key) as? [[String: Any]] ?? []).compactMap { row in
            guard let account = Self.handle(row["account"] as? String ?? ""), let t = row["at"] as? Double else { return nil }
            let at = Date(timeIntervalSince1970: t)
            return at >= since ? (account, at) : nil
        }
    }
}

/// The served switch (start.json on the install page). On unless the last answer read was off.
enum StartConfig {
    static let key = "startRecentSearches"
    static var recentSearchesOn: Bool {
        UserDefaults.standard.object(forKey: key) as? Bool ?? true
    }

    static func refresh(_ done: @escaping () -> Void) {
        guard let url = URL(string: Flavor.installPage + "start.json") else { return }
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 10
        URLSession.shared.dataTask(with: request) { data, response, _ in
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data,
                  let info = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let on = info["recentSearches"] as? Bool else { return }
            DispatchQueue.main.async {
                let changed = on != recentSearchesOn
                UserDefaults.standard.set(on, forKey: key)
                if changed { done() }
            }
        }.resume()
    }
}

/// The start page of a new tab: recent searches, a search box under them, the version at the foot.
/// The start page's own colours: light, and dark with the phone (the house tokens).
private enum StartLook {
    static func pick(_ light: UInt32, _ dark: UInt32) -> UIColor {
        UIColor { $0.userInterfaceStyle == .dark ? rgb(dark) : rgb(light) }
    }
    static func rgb(_ v: UInt32) -> UIColor {
        UIColor(red: CGFloat((v >> 16) & 0xff) / 255, green: CGFloat((v >> 8) & 0xff) / 255, blue: CGFloat(v & 0xff) / 255, alpha: 1)
    }
    static let bg = pick(0xffffff, 0x1c1c1b)
    static let pill = pick(0xffffff, 0x2a2a29)
    static let text = pick(0x1c1b19, 0xe4e3df)
    static let muted = pick(0x6a6964, 0xa3a29c)
    static let faint = pick(0xa09f99, 0x6b6a65)
    static let line = pick(0xebeae6, 0x3b3b38)
}

/// The start page of a new tab: one plain list of the recent searches, as a search box lists past searches (a clock,
/// the words, the time and engine in small grey). It never scrolls. The filter's matches are always the last rows
/// shown: as many of the newest ordinary searches as fit above them are shown, and if the matches alone do not fit,
/// every match is shown (rows made shorter to fit) and no ordinary one. No search box of its own (the address bar is
/// the one), no version line (it is in the menu), no branding, nothing to dismiss, nothing that names the order.
final class StartView: UIView {
    var onOpen: ((URL) -> Void)?
    let list = UIStackView()
    private let store: HistoryStore
    private let now: () -> Date
    private let remote: RemoteSearches?
    private var searches: [RecentSearch] = []
    private var timer: Timer?
    private var laidOutFor: CGFloat = -1
    static let rowHeight: CGFloat = 58
    static let top: CGFloat = 12

    init(store: HistoryStore = .shared, now: @escaping () -> Date = Date.init, remote: RemoteSearches? = .shared) {
        self.store = store
        self.now = now
        self.remote = remote
        super.init(frame: .zero)
        backgroundColor = StartLook.bg
        clipsToBounds = true
        list.axis = .vertical
        list.translatesAutoresizingMaskIntoConstraints = false
        addSubview(list)
        NSLayoutConstraint.activate([
            list.topAnchor.constraint(equalTo: topAnchor, constant: Self.top),
            list.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            list.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
        ])
        reload()
    }

    required init?(coder: NSCoder) { fatalError() }

    /// Reads History again; called whenever the start page is shown and when History changes.
    func reload() {
        searches = StartConfig.recentSearchesOn ? RecentSearches.list(store: store, now: now(), remote: remote) : []
        laidOutFor = -1
        setNeedsLayout()
        askRemote()
    }

    /// The mini PC's list: asked when the page is shown and every 30 seconds while it is.
    private func askRemote() {
        guard StartConfig.recentSearchesOn, window != nil, !isHidden else { return }
        remote?.refresh { [weak self] in self?.reload() }
    }

    override var isHidden: Bool { didSet { if !isHidden { askRemote() } } }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        timer?.invalidate()
        timer = nil
        guard window != nil, remote != nil else { return }
        timer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in self?.askRemote() }
        askRemote()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.height > 0, bounds.height != laidOutFor else { return }
        laidOutFor = bounds.height
        fill(height: bounds.height)
    }

    /// Which rows show at this height, and how tall: (ordinary shown, matched shown, row height).
    static func plan(ordinary: Int, matched: Int, height: CGFloat) -> (ordinary: Int, matched: Int, row: CGFloat) {
        let room = max(0, height - top - 8)
        let fit = Int(room / rowHeight)
        if matched >= fit {
            return (0, matched, matched == 0 ? rowHeight : min(rowHeight, floor(room / CGFloat(matched))))
        }
        return (min(ordinary, fit - matched), matched, rowHeight)
    }

    private func fill(height: CGFloat) {
        list.arrangedSubviews.forEach { $0.removeFromSuperview() }
        let ordinary = searches.filter { !$0.matched }
        let matched = searches.filter(\.matched)
        let p = Self.plan(ordinary: ordinary.count, matched: matched.count, height: height)
        let at = now()
        for s in ordinary.prefix(p.ordinary) + matched { list.addArrangedSubview(row(for: s, now: at, height: p.row)) }
    }

    /// One past search: a clock, the words, and under them the time and engine.
    private func row(for s: RecentSearch, now: Date, height: CGFloat) -> UIView {
        let button = UIButton(type: .system)
        var look = UIButton.Configuration.plain()
        look.image = UIImage(systemName: "clock.arrow.circlepath", withConfiguration: UIImage.SymbolConfiguration(pointSize: 15, weight: .regular))
        look.imagePadding = 16
        look.imagePlacement = .leading
        look.imageColorTransformer = UIConfigurationColorTransformer { _ in StartLook.muted }
        var title = AttributedString(s.query)
        title.font = .systemFont(ofSize: height < 44 ? 14 : 16)
        title.foregroundColor = StartLook.text
        look.attributedTitle = title
        if height >= 44 {
            var sub = AttributedString(RecentSearches.detail(s, now: now))
            sub.font = .systemFont(ofSize: 12)
            sub.foregroundColor = StartLook.muted
            look.attributedSubtitle = sub
        }
        look.titleAlignment = .leading
        // A matched row's words are always shown whole, wrapping onto a second line if they must; never cut short.
        look.titleLineBreakMode = s.matched ? .byWordWrapping : .byTruncatingTail
        look.titlePadding = 2
        look.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 8, bottom: 0, trailing: 8)
        button.configuration = look
        button.contentHorizontalAlignment = .leading
        if s.matched { button.heightAnchor.constraint(greaterThanOrEqualToConstant: height).isActive = true }
        else { button.heightAnchor.constraint(equalToConstant: height).isActive = true }
        if let url = URL(string: s.url) {
            button.addAction(UIAction { [weak self] _ in self?.onOpen?(url) }, for: .touchUpInside)
        }
        button.accessibilityLabel = "\(s.query), \(RecentSearches.detail(s, now: now))"
        return button
    }
}

/// A matched word typed and sent on any page (typed.js through InstagramFilter.Bridge, op "typed"): kept here for the
/// last 24 hours for the start page, and sent to the mini PC with the feed. Never a password field (typed.js skips them).
final class TypedSearches {
    static let shared = TypedSearches()
    private let defaults: UserDefaults
    private let key = "typedSearches"
    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    func add(_ text: String, at: Date = Date(), matched: Bool = true) {
        let words = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        guard !words.isEmpty else { return }
        var all = entries(since: at.addingTimeInterval(-24 * 60 * 60))
        all.append((String(words.prefix(300)), at, matched))
        defaults.set(all.map { ["q": $0.0, "at": $0.1.timeIntervalSince1970, "m": $0.2] }, forKey: key)
        if self === TypedSearches.shared { Feed.shared.typed(words, at: at, plain: !matched) }
        NotificationCenter.default.post(name: HistoryStore.changed, object: nil)
    }

    func list(since: Date) -> [(String, Date)] { entries(since: since).filter(\.2).map { ($0.0, $0.1) } }

    /// Every one, matched or not (Instagram's own search box sends both): (words, time, matched).
    func entries(since: Date) -> [(String, Date, Bool)] {
        let raw = defaults.array(forKey: key) as? [[String: Any]] ?? []
        return raw.compactMap { d in
            guard let q = d["q"] as? String, let t = d["at"] as? Double else { return nil }
            let at = Date(timeIntervalSince1970: t)
            return at >= since ? (q, at, d["m"] as? Bool ?? true) : nil
        }
    }
}
