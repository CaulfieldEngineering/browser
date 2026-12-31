import UIKit
import WebKit

// Only in the YouTube app. How a stopped search (a hashtag's page too) looks: YouTube's own bar with its search box, and
// "No results" in the page under it (yt-list.js, none). Looks only: what stops it, records it and counts it is where it
// was (Policy, the tab's address watch, HistoryRecorder), and the calm screen itself is still up, only not drawn: it
// is what Back, Share and the rest ask (`BlockedView.isHidden`).
//
// The page's own content stays out of view until the page is at an address that is not stopped, or is another page.
@MainActor
final class NoResults {
    static let shared = NoResults()
    private weak var screen: BlockedView?
    private weak var web: WKWebView?
    private var address: URL?
    private var watch: NSKeyValueObservation?
    /// A search stopped before there was a page with a bar (a link from another app): YouTube's home is loaded under it.
    private var waitsForBar = false
    private var isOn = false
    private var covered = false

    private var controller: BrowserViewController? {
        var r: UIResponder? = screen
        while let x = r { if let vc = x as? BrowserViewController { return vc }; r = x.next }
        return nil
    }

    /// The calm screen was shown: for a search, the page takes its place as soon as it can.
    func stopped(_ screen: BlockedView, search: Bool) {
        self.screen = screen
        guard search, let web = controller?.current?.webView else { isOn = false; waitsForBar = false; watch = nil; return }
        // YouTube opens its search box by adding #searching to the address: the same stopped page, already covered.
        if isOn, self.web === web, Self.page(web.url) == Self.page(address), covered {
            hideScreen()
            // A page whose process ended and came back has no cover.
            web.evaluateJavaScript("!!document.getElementById('ytl-none')") { [weak self] there, _ in
                guard let self, self.isOn, there as? Bool != true else { return }
                self.covered = false
                screen.show(title: SearchBlock.termTitle, reason: SearchBlock.termReason, address: "")
            }
            return
        }
        self.web = web
        isOn = true
        covered = false
        address = web.url
        // Leaving by YouTube's own bar (its logo, another search) changes the address in the page.
        watch = web.observe(\.url, options: [.new]) { [weak self] web, _ in
            MainActor.assumeIsolated {
                guard let self, self.isOn, let url = web.url, Self.page(url) != Self.page(self.address), !HistoryRecorder.stoppedOnArrival(url) else { return }
                if self.address.map(HistoryRecorder.stoppedOnArrival) ?? false {
                    // The stopped page's own content may still be there for a moment: the new page is loaded, and the
                    // cover goes with the old one.
                    self.isOn = false
                    self.watch = nil
                    web.load(URLRequest(url: url))
                }
                self.controller?.current?.blocked = nil
                self.screen?.isHidden = true
            }
        }
        cover { [weak self] there in
            guard let self, !there, self.isOn, let web = self.web else { return }
            self.waitsForBar = true
            web.load(URLRequest(url: YouTubeApp.home))
        }
    }

    /// The address without its fragment.
    private static func page(_ url: URL?) -> String? { url?.absoluteString.split(separator: "#", omittingEmptySubsequences: false).first.map(String.init) }

    private func hideScreen() { screen?.alpha = 0; screen?.isUserInteractionEnabled = false }

    private func cover(_ done: @escaping (Bool) -> Void) {
        web?.__evaluateJavaScript("globalThis.__ytList ? __ytList.none(true) : false", inFrame: nil, in: InstagramFilter.world) { [weak self] value, _ in
            let there = value as? Bool ?? false
            MainActor.assumeIsolated {
                guard let self, self.isOn else { return }
                self.covered = there
                if there { self.hideScreen() }
                done(there)
            }
        }
    }

    /// The page has YouTube's bar now.
    func barIsThere() {
        guard waitsForBar, let web, let screen, let tab = controller?.current, tab.webView === web else { return }
        waitsForBar = false
        let info = BlockedInfo(title: SearchBlock.termTitle, reason: SearchBlock.termReason, address: "", calm: false)
        tab.blocked = info
        screen.show(title: info.title, reason: info.reason, address: info.address)
    }

    /// The back arrow on it: as the calm screen's button did (YouTube's home from a stopped address). False when no
    /// stopped search is up.
    func leave() -> Bool {
        guard isOn, let screen, !screen.isHidden else { return false }
        screen.onBack?()
        return true
    }

    /// The calm screen was taken away.
    func over() {
        guard isOn, !waitsForBar else { return }
        isOn = false
        watch = nil
        // A stopped address keeps its cover: the page that is leaving it takes it away with itself.
        guard let web, !(web.url.map(HistoryRecorder.stoppedOnArrival) ?? false) else { return }
        web.__evaluateJavaScript("globalThis.__ytList ? __ytList.none(false) : false", inFrame: nil, in: InstagramFilter.world) { _, _ in }
    }
}
