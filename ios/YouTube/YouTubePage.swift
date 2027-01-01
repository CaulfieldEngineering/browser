import UIKit
import WebKit

// Only in the YouTube app (this folder is not in the other apps), so a change here offers an update to that app alone.
//
// The back arrow and the search box's recent searches (yt-list.js, in the filter's world, after the shared scripts). The
// searches are this app's own record of the last 24 hours, the one the other lists read (RecentSearches.swift): nothing
// new is kept, and nothing is sent anywhere.
enum YouTubePage {
    static let handler = "ytl"

    static func attach(to ucc: WKUserContentController, web: WKWebView? = nil) {
        if let web { EdgeStrip.add(to: web); SearchBarCheck.shared.web = web }
        if let script, !ucc.userScripts.contains(where: { $0.source == script.source }) { ucc.addUserScript(script) }
        ucc.removeScriptMessageHandler(forName: handler, contentWorld: InstagramFilter.world)
        ucc.addScriptMessageHandler(Receiver(), contentWorld: InstagramFilter.world, name: handler)
        MainActor.assumeIsolated { Leaving.attach(to: ucc); SleepTimer.attach(to: ucc) } // leaving the app while a video plays; the sleep timer
    }

    static let script: WKUserScript? = {
        guard let url = Bundle.main.url(forResource: "yt-list", withExtension: "js"), let source = try? String(contentsOf: url, encoding: .utf8) else {
            assertionFailure("missing yt-list")
            return nil
        }
        return WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: InstagramFilter.world)
    }()

    /// The back arrow in YouTube's bar: the page before, or YouTube's home when there is none.
    static func back(_ web: WKWebView?) {
        guard let web else { return }
        if web.canGoBack { web.goBack() } else { web.load(URLRequest(url: YouTubeApp.home)) }
    }

    /// The page reaches the bottom of the screen: YouTube's page is made for the whole screen (viewport-fit=cover) and
    /// keeps its own bars clear of the home indicator (env(safe-area-inset-bottom)), so nothing is cut off above a band.
    static func fillToTheBottom(_ card: UIView, in view: UIView) {
        for c in view.constraints where c.firstItem === card && c.firstAttribute == .bottom { c.isActive = false }
        card.bottomAnchor.constraint(equalTo: view.bottomAnchor).isActive = true
    }

    /// The searches made in this app in the last day, stopped ones too: the matched ones first (pinned, as in the
    /// Instagram app's list), then the others, newest first.
    static func recent(store: HistoryStore = .shared, typed: TypedSearches? = .shared, now: Date = Date()) -> [RecentSearch] {
        let all = RecentSearches.list(store: store, now: now, typed: typed).filter { s in
            // Searches on YouTube, and words typed and sent on its pages; not an address or a stopped page's site.
            !s.site && (s.engine == "YouTube" || (s.engine.isEmpty && !(URL(string: s.url).map(YouTubeApp.isYouTube) ?? false)))
        }
        return all.filter(\.matched) + all.filter { !$0.matched }
    }

    private final class Receiver: NSObject, WKScriptMessageHandlerWithReply {
        func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
            guard message.frameInfo.isMainFrame else { return replyHandler(nil, "bad") }
            if message.body as? String == "back" {
                if !NoResults.shared.leave() { YouTubePage.back(message.webView) }
                return replyHandler(true, nil)
            }
            if message.body as? String == "bar" { NoResults.shared.barIsThere(); return replyHandler(true, nil) }
            // The words YouTube took a misspelled search for (youtube-filter.js, correction).
            if let words = (message.body as? [String: Any])?["words"] as? String { return replyHandler(SearchBlock.isSuggestiveText(words), nil) }
            guard message.body as? String == "recent" else { return replyHandler(nil, "bad") }
            if let web = message.webView { VideoLook.shared.start(web) } // a page of ours is up (VideoLook.swift)
            replyHandler(YouTubePage.recent().prefix(100).map { ["q": $0.query, "at": $0.at.timeIntervalSince1970 * 1000] as [String: Any] }, nil)
        }
    }
}

/// The swipe back from the left edge, on a page that takes every touch for itself (YouTube's player): WebKit lets such a
/// page stop its back gesture. The touches that start in the first points at the edge, below YouTube's bar, land on this
/// strip instead of the page; scrolling and the back gesture are above it in the view tree and still get them. Out of the
/// way wherever there is nothing to go back to.
final class EdgeStrip: UIView {
    static let width: CGFloat = 14
    private weak var web: WKWebView?

    static func add(to web: WKWebView) {
        let scroll = web.scrollView
        guard !scroll.subviews.contains(where: { $0 is EdgeStrip }) else { return }
        let strip = EdgeStrip()
        strip.web = web
        strip.backgroundColor = .clear
        strip.isAccessibilityElement = false
        strip.layer.zPosition = 1
        strip.translatesAutoresizingMaskIntoConstraints = false
        scroll.addSubview(strip)
        NSLayoutConstraint.activate([
            strip.leadingAnchor.constraint(equalTo: scroll.frameLayoutGuide.leadingAnchor),
            strip.topAnchor.constraint(equalTo: scroll.frameLayoutGuide.topAnchor, constant: 48),
            strip.bottomAnchor.constraint(equalTo: scroll.frameLayoutGuide.bottomAnchor),
            strip.widthAnchor.constraint(equalToConstant: width),
        ])
    }

    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        guard let web, web.allowsBackForwardNavigationGestures, web.canGoBack else { return false }
        return super.point(inside: point, with: event)
    }
}

/// Is YouTube's bar in view when the keyboard is up for its search box? Told to the feed in numbers, how far off it was:
/// by the page's own measure, and the scroll view's against the page's; and where the page's view starts on the screen.
final class SearchBarCheck {
    static let shared = SearchBarCheck()
    weak var web: WKWebView?

    private init() {
        NotificationCenter.default.addObserver(forName: UIResponder.keyboardDidShowNotification, object: nil, queue: .main) { [weak self] _ in self?.look() }
    }

    private static let script = """
    (() => { const i = document.activeElement, h = i && i.closest && i.closest('.mobile-topbar-header'); if (!h) return ''; \
    const r = h.getBoundingClientRect(), v = visualViewport; return [Math.round(r.top - v.offsetTop), Math.round(scrollY + v.offsetTop)].join(' '); })()
    """

    private func look() {
        guard let web, web.window != nil else { return }
        web.evaluateJavaScript(Self.script) { [weak web] value, _ in
            guard let web, let parts = (value as? String)?.split(separator: " ").compactMap({ Int($0) }), parts.count == 2 else { return }
            let apart = Int((web.scrollView.contentOffset.y + web.scrollView.adjustedContentInset.top).rounded()) - parts[1]
            let there = abs(parts[0]) <= 4 && abs(apart) <= 4
            Feed.shared.beat(there ? "bar:there" : "bar:away", data: "{\"page\":\(parts[0]),\"view\":\(apart),\"top\":\(Int(web.convert(CGPoint.zero, to: nil).y))}")
        }
    }
}
