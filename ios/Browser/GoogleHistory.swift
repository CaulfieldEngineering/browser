import Foundation
import WebKit

// Google's past searches stay (Joe, 2026-12-17, with the start page's recent searches: what is searched stays on
// display). On Google's pages the Delete and Remove buttons beside past searches in the search box are taken off the
// page and their taps refused; the request that deletes one (/complete/deleteitems, any Google domain, and any
// /complete/ request carrying a delq= search to delete) is refused on the network; and the pages that delete or pause
// Google's own record of searches (myactivity.google.com, history.google.com, myaccount.google.com/activitycontrols)
// do not open. No switch. Turning any of it off is loosening.
enum GoogleHistory {
    static let title = "This page is not opened here"
    static let reason = "Search history stays as it is in this browser."

    /// A page that deletes or pauses Google's record of searches.
    static func isBlockedPage(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let host = url.host?.lowercased() else { return false }
        if host == "myactivity.google.com" || host.hasSuffix(".myactivity.google.com") { return true }
        if host == "history.google.com" { return true }
        if host == "myaccount.google.com" {
            let path = url.path.lowercased()
            return path.hasPrefix("/activitycontrols") || path.hasPrefix("/u/") && path.contains("/activitycontrols")
                || path.hasPrefix("/delete-activity") || path.hasPrefix("/myactivity")
        }
        if isGoogle(host), isDeleteRequest(url) { return true }
        return false
    }

    static func isGoogle(_ host: String) -> Bool {
        let label = host.split(separator: ".").first.map(String.init) ?? host
        return label == "google" || host.hasPrefix("www.google.") || host.hasPrefix("google.") || host.contains(".google.")
    }

    /// The request the search box sends to delete a past search.
    static func isDeleteRequest(_ url: URL) -> Bool {
        let path = url.path.lowercased()
        if path.hasPrefix("/complete/delete") { return true }
        if path.hasPrefix("/complete/") {
            return (URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []).contains { $0.name.lowercased() == "delq" }
        }
        return false
    }

    /// The same on the network, for requests a page makes without navigating (fetch, XHR, frames).
    static let rules = """
    [
      {"trigger":{"url-filter":"^https?://[^/]*google\\\\.[^/]*/complete/delete"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://[^/]*google\\\\.[^/]*/complete/.*[?&]delq="},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://([^/]*\\\\.)?myactivity\\\\.google\\\\.com"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://history\\\\.google\\\\.com"},"action":{"type":"block"}},
      {"trigger":{"url-filter":"^https?://myaccount\\\\.google\\\\.com/(u/[0-9]+/)?activitycontrols"},"action":{"type":"block"}}
    ]
    """

    /// On Google's pages: the Delete and Remove controls in the search box's list of past searches go, and a tap on one
    /// that slips through does nothing.
    static let script = """
    (function () {
      if (window.__ceGoogleHistory) return; window.__ceGoogleHistory = true;
      var WORD = /^(delete|remove)\\b/i;
      function isDelete(el) {
        if (!el || el.nodeType !== 1) return false;
        var label = (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
        var text = (el.textContent || '').trim();
        if (!(WORD.test(label) || /^(delete|remove)$/i.test(text))) return false;
        return !!el.closest('[role="listbox"], [role="option"], .sbct, .sbic, .erkvQe, .UUbT9, .aajZCb, ul[role="presentation"], .OBMEnb, form[role="search"], form[action="/search"]');
      }
      function sweep(root) {
        var els = (root || document).querySelectorAll('[aria-label], [title], div[role="button"], span[role="button"], button, a');
        for (var i = 0; i < els.length; i++) if (isDelete(els[i])) els[i].style.setProperty('display', 'none', 'important');
      }
      function refuse(e) {
        for (var n = e.target; n && n !== document; n = n.parentNode) {
          if (isDelete(n)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
        }
      }
      ['click', 'mousedown', 'pointerdown', 'touchstart', 'touchend', 'pointerup', 'mouseup'].forEach(function (t) {
        document.addEventListener(t, refuse, true);
      });
      sweep(document);
      new MutationObserver(function () { sweep(document); }).observe(document.documentElement, { childList: true, subtree: true });
    })();
    """

    private static var rule: WKContentRuleList?
    private static var waiting: [(WKContentRuleList?) -> Void] = []

    static func prepare(_ completion: @escaping (WKContentRuleList?) -> Void) {
        if let rule { completion(rule); return }
        waiting.append(completion)
        guard waiting.count == 1 else { return }
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "google-history-v1", encodedContentRuleList: rules) { result, _ in
            DispatchQueue.main.async {
                rule = result
                let callbacks = waiting
                waiting.removeAll()
                callbacks.forEach { $0(result) }
            }
        }
    }

    /// The network rules and the page script, on a web view.
    static func attach(to web: WKWebView) {
        prepare { [weak web] rule in
            guard let web, let rule else { return }
            web.configuration.userContentController.add(rule)
        }
        let source = "if (/^(www\\.)?google\\./.test(location.hostname)) {" + script + "}"
        web.configuration.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: false))
    }
}
