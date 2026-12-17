import UIKit

// The start page's recent searches (Joe, 2026-12-17: "if I start searching for "encouraging" content, it's plastered
// on display"). Every search of the last 24 hours, read from History (HistoryStore: nothing new is kept and nothing is
// sent anywhere new), one list under "Recent searches". Searches the filter's own search words match
// (SearchBlock.isSuggestiveText, the same list that stops them) are sorted to the top, newest first among them, then
// the rest, newest first; every row looks the same and nothing on the page names the split ("just, list them as recent
// searches and happen to sort them to the top"). Nothing here hides, dismisses or deletes a search. The served switch
// start.json on the install page ({"recentSearches": false}) turns the list off without a new build; it ships on, and
// when the file cannot be read the last answer stands (on, until one says otherwise).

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

    /// Every search in the last day, the filter's matches first (newest first), then the rest (newest first). The same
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
        return out.filter { $0.matched } + out.filter { !$0.matched }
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
final class StartView: UIView, UITextFieldDelegate {
    var onOpen: ((URL) -> Void)?
    private let scroll = UIScrollView()
    private let stack = UIStackView()
    private let box = UITextField()
    private let version: String

    init(version: String) {
        self.version = version
        super.init(frame: .zero)
        backgroundColor = Look.bg
        scroll.alwaysBounceVertical = true
        scroll.keyboardDismissMode = .interactive
        stack.axis = .vertical
        stack.spacing = 0
        for v in [scroll, stack] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false }
        addSubview(scroll)
        scroll.addSubview(stack)
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: topAnchor),
            scroll.bottomAnchor.constraint(equalTo: bottomAnchor),
            scroll.leadingAnchor.constraint(equalTo: leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: trailingAnchor),
            stack.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 20),
            stack.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -24),
            stack.leadingAnchor.constraint(equalTo: scroll.frameLayoutGuide.leadingAnchor, constant: 20),
            stack.trailingAnchor.constraint(equalTo: scroll.frameLayoutGuide.trailingAnchor, constant: -20),
        ])

        box.placeholder = "Search or type an address"
        box.attributedPlaceholder = NSAttributedString(string: "Search or type an address", attributes: [.foregroundColor: Look.faint])
        box.textColor = Look.text
        box.font = .systemFont(ofSize: 15)
        box.backgroundColor = Look.raised
        box.layer.cornerRadius = 10
        box.layer.cornerCurve = .continuous
        box.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 12, height: 1))
        box.leftViewMode = .always
        box.clearButtonMode = .whileEditing
        box.returnKeyType = .go
        box.autocapitalizationType = .none
        box.autocorrectionType = .no
        box.keyboardType = .webSearch
        box.delegate = self
        box.accessibilityLabel = "Search or type an address"
        box.heightAnchor.constraint(equalToConstant: 40).isActive = true
        reload()
    }

    required init?(coder: NSCoder) { fatalError() }

    /// Reads History again; called whenever the start page is shown and when History changes.
    func reload(now: Date = Date()) {
        stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        if StartConfig.recentSearchesOn {
            let head = UILabel()
            head.text = "Recent searches"
            head.font = .systemFont(ofSize: 13, weight: .semibold)
            head.textColor = Look.muted
            stack.addArrangedSubview(head)
            stack.setCustomSpacing(6, after: head)
            let searches = RecentSearches.list(now: now)
            if searches.isEmpty {
                let none = UILabel()
                none.text = "No searches in the last day."
                none.font = .systemFont(ofSize: 15)
                none.textColor = Look.muted
                stack.addArrangedSubview(none)
                stack.setCustomSpacing(20, after: none)
            }
            for (i, s) in searches.enumerated() {
                let row = row(for: s, now: now)
                stack.addArrangedSubview(row)
                if i == searches.count - 1 { stack.setCustomSpacing(20, after: row) }
            }
        }
        stack.addArrangedSubview(box)
        stack.setCustomSpacing(28, after: box)
        let foot = UILabel()
        foot.text = version
        foot.font = .systemFont(ofSize: 13)
        foot.textColor = Look.faint
        foot.textAlignment = .center
        stack.addArrangedSubview(foot)
    }

    private func row(for s: RecentSearch, now: Date) -> UIView {
        let button = UIButton(type: .system)
        var look = UIButton.Configuration.plain()
        var title = AttributedString(s.query)
        title.font = .systemFont(ofSize: 15)
        title.foregroundColor = Look.text
        look.attributedTitle = title
        var sub = AttributedString(RecentSearches.detail(s, now: now))
        sub.font = .systemFont(ofSize: 12)
        sub.foregroundColor = Look.muted
        look.attributedSubtitle = sub
        look.titleAlignment = .leading
        look.titleLineBreakMode = .byTruncatingTail
        look.titlePadding = 2
        look.contentInsets = NSDirectionalEdgeInsets(top: 8, leading: 0, bottom: 8, trailing: 0)
        button.configuration = look
        button.contentHorizontalAlignment = .leading
        let line = UIView()
        line.backgroundColor = Look.line
        line.translatesAutoresizingMaskIntoConstraints = false
        button.addSubview(line)
        NSLayoutConstraint.activate([
            line.heightAnchor.constraint(equalToConstant: 1 / UIScreen.main.scale),
            line.leadingAnchor.constraint(equalTo: button.leadingAnchor),
            line.trailingAnchor.constraint(equalTo: button.trailingAnchor),
            line.bottomAnchor.constraint(equalTo: button.bottomAnchor),
        ])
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
