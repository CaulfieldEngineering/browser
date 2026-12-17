import UIKit

// The start page's recent searches (Joe, 2026-12-17: "if I start searching for "encouraging" content, it's plastered
// on display"). Every search of the last 24 hours, read from History (HistoryStore: one JSON line per visit, a file per
// month in Application Support, kept across launches and updates; nothing new is kept and nothing is sent anywhere
// new). Ordinary searches come first, newest first; searches the filter's own search words match
// (SearchBlock.isSuggestiveText, the same list that stops them) come last, newest first, pinned to the bottom of the
// page so they are always on screen ("put the suggestive searches at the bottom but ensure they're always visible"):
// only the ordinary ones scroll. Every row looks the same; nothing on the page names the split or the 24 hours.
// Nothing here hides, dismisses or deletes a search. The served switch start.json on the install page
// ({"recentSearches": false}) turns the list off without a new build; it ships on, and when the file cannot be read the
// last answer stands.

struct RecentSearch: Equatable {
    let query: String
    let engine: String
    let at: Date
    let url: String
    /// Matched by the filter's search words; sorted first, shown the same.
    let matched: Bool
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

    /// Every search in the last day: the ordinary ones newest first, then the filter's matches, newest first. The same
    /// search on the same engine a moment later (a page rewriting its own address) is one search.
    static func list(store: HistoryStore = .shared, now: Date = Date()) -> [RecentSearch] {
        let since = now.addingTimeInterval(-window)
        var visits: [Visit] = []
        for month in store.months().prefix(2) { visits += store.visits(in: month).filter { $0.at >= since && $0.at <= now.addingTimeInterval(60) } }
        visits.sort { $0.at > $1.at }
        var out: [RecentSearch] = []
        for v in visits {
            guard let s = search(in: v.url) else { continue }
            if let last = out.last, last.query.lowercased() == s.query.lowercased(), last.engine == s.engine,
               last.at.timeIntervalSince(v.at) < 120 { continue }
            out.append(RecentSearch(query: s.query, engine: s.engine, at: v.at, url: v.url, matched: SearchBlock.isSuggestiveText(s.query)))
        }
        return out.filter { !$0.matched } + out.filter { $0.matched }
    }

    /// "11:40 PM · Google", or "Yesterday 11:40 PM · Google". Always the 12-hour clock.
    static func detail(_ s: RecentSearch, now: Date = Date(), calendar: Calendar = .current) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = calendar.timeZone
        f.dateFormat = "h:mm a"
        let day = calendar.isDate(s.at, inSameDayAs: now) ? "" : "Yesterday "
        return "\(day)\(f.string(from: s.at)) · \(s.engine)"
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

/// The start page of a new tab, after a phone search page: a rounded search box with a soft shadow at the top, the
/// ordinary recent searches under it (they scroll), and the filter's matches pinned at the bottom, never scrolled away.
/// Each row as a search box lists past searches: a clock, the words, the time and engine in small grey. No branding,
/// nothing to dismiss, nothing that names the order.
final class StartView: UIView, UITextFieldDelegate {
    var onOpen: ((URL) -> Void)?
    private let scroll = UIScrollView()
    private let stack = UIStackView()
    private let pill = UIView()
    private let box = UITextField()
    private let list = UIStackView()
    /// The filter's matches: outside the scroll, at the bottom of the page.
    private let pinned = UIStackView()
    private let foot = UILabel()

    init(version: String) {
        super.init(frame: .zero)
        backgroundColor = StartLook.bg
        scroll.alwaysBounceVertical = true
        scroll.keyboardDismissMode = .interactive
        stack.axis = .vertical
        list.axis = .vertical
        pinned.axis = .vertical
        for v in [scroll, stack, box, pill, pinned] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false }
        addSubview(scroll)
        addSubview(pill)
        addSubview(pinned)
        scroll.addSubview(stack)

        // The search box: a pill with a soft shadow, a magnifier at its start.
        pill.backgroundColor = StartLook.pill
        pill.layer.cornerRadius = 24
        pill.layer.cornerCurve = .continuous
        pill.layer.shadowColor = UIColor.black.cgColor
        pill.layer.shadowOpacity = 0.12
        pill.layer.shadowRadius = 8
        pill.layer.shadowOffset = CGSize(width: 0, height: 2)
        pill.layer.borderWidth = 1 / UIScreen.main.scale
        pill.layer.borderColor = StartLook.line.resolvedColor(with: traitCollection).cgColor
        let glass = UIImageView(image: UIImage(systemName: "magnifyingglass", withConfiguration: UIImage.SymbolConfiguration(pointSize: 16, weight: .regular)))
        glass.tintColor = StartLook.muted
        glass.translatesAutoresizingMaskIntoConstraints = false
        pill.addSubview(glass)
        pill.addSubview(box)
        box.attributedPlaceholder = NSAttributedString(string: "Search or type an address", attributes: [.foregroundColor: StartLook.faint])
        box.textColor = StartLook.text
        box.tintColor = Look.accent
        box.font = .systemFont(ofSize: 16)
        box.clearButtonMode = .whileEditing
        box.returnKeyType = .go
        box.autocapitalizationType = .none
        box.autocorrectionType = .no
        box.keyboardType = .webSearch
        box.delegate = self
        box.accessibilityLabel = "Search or type an address"

        foot.text = version
        foot.font = .systemFont(ofSize: 12)
        foot.textColor = StartLook.faint
        foot.textAlignment = .center

        stack.addArrangedSubview(list)
        stack.setCustomSpacing(32, after: list)
        stack.addArrangedSubview(foot)

        NSLayoutConstraint.activate([
            pill.topAnchor.constraint(equalTo: topAnchor, constant: 24),
            pill.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            pill.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            scroll.topAnchor.constraint(equalTo: pill.bottomAnchor, constant: 8),
            scroll.bottomAnchor.constraint(equalTo: pinned.topAnchor),
            scroll.leadingAnchor.constraint(equalTo: leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: trailingAnchor),
            pinned.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            pinned.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            pinned.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -8),
            pinned.topAnchor.constraint(greaterThanOrEqualTo: pill.bottomAnchor, constant: 8),
            stack.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 2),
            stack.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -24),
            stack.leadingAnchor.constraint(equalTo: scroll.frameLayoutGuide.leadingAnchor, constant: 16),
            stack.trailingAnchor.constraint(equalTo: scroll.frameLayoutGuide.trailingAnchor, constant: -16),
            pill.heightAnchor.constraint(equalToConstant: 48),
            glass.leadingAnchor.constraint(equalTo: pill.leadingAnchor, constant: 16),
            glass.centerYAnchor.constraint(equalTo: pill.centerYAnchor),
            box.leadingAnchor.constraint(equalTo: glass.trailingAnchor, constant: 12),
            box.trailingAnchor.constraint(equalTo: pill.trailingAnchor, constant: -12),
            box.topAnchor.constraint(equalTo: pill.topAnchor),
            box.bottomAnchor.constraint(equalTo: pill.bottomAnchor),
        ])
        reload()
    }

    required init?(coder: NSCoder) { fatalError() }

    override func traitCollectionDidChange(_ previous: UITraitCollection?) {
        super.traitCollectionDidChange(previous)
        pill.layer.borderColor = StartLook.line.resolvedColor(with: traitCollection).cgColor
        pill.layer.shadowOpacity = traitCollection.userInterfaceStyle == .dark ? 0.4 : 0.12
    }

    /// Reads History again; called whenever the start page is shown and when History changes.
    func reload(now: Date = Date()) {
        list.arrangedSubviews.forEach { $0.removeFromSuperview() }
        pinned.arrangedSubviews.forEach { $0.removeFromSuperview() }
        guard StartConfig.recentSearchesOn else { return }
        let all = RecentSearches.list(now: now)
        let matched = all.filter(\.matched)
        // Many matches get tighter rows so every one still fits on the screen.
        let tight = matched.count > 6
        for s in all where !s.matched { list.addArrangedSubview(row(for: s, now: now, tight: false)) }
        for s in matched { pinned.addArrangedSubview(row(for: s, now: now, tight: tight)) }
    }

    /// One past search, as a search box lists them: a clock, the words, and under them the time and engine.
    private func row(for s: RecentSearch, now: Date, tight: Bool) -> UIView {
        let button = UIButton(type: .system)
        var look = UIButton.Configuration.plain()
        look.image = UIImage(systemName: "clock.arrow.circlepath", withConfiguration: UIImage.SymbolConfiguration(pointSize: 15, weight: .regular))
        look.imagePadding = 16
        look.imagePlacement = .leading
        look.imageColorTransformer = UIConfigurationColorTransformer { _ in StartLook.muted }
        var title = AttributedString(s.query)
        title.font = .systemFont(ofSize: 16)
        title.foregroundColor = StartLook.text
        look.attributedTitle = title
        var sub = AttributedString(RecentSearches.detail(s, now: now))
        sub.font = .systemFont(ofSize: 12)
        sub.foregroundColor = StartLook.muted
        look.attributedSubtitle = sub
        look.titleAlignment = .leading
        look.titleLineBreakMode = .byTruncatingTail
        look.titlePadding = 2
        look.contentInsets = NSDirectionalEdgeInsets(top: tight ? 3 : 10, leading: 16, bottom: tight ? 3 : 10, trailing: 12)
        button.configuration = look
        button.contentHorizontalAlignment = .leading
        if let url = URL(string: s.url) {
            button.addAction(UIAction { [weak self] _ in self?.onOpen?(url) }, for: .touchUpInside)
        }
        button.accessibilityLabel = "\(s.query), \(RecentSearches.detail(s, now: now))"
        return button
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        if let url = Search.destination(for: textField.text ?? "") { onOpen?(url) }
        textField.text = ""
        textField.resignFirstResponder()
        return false
    }
}
