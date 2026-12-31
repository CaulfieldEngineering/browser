import UIKit
import WebKit

// The Browser hands Instagram's and Facebook's own pages to the Instagram and Facebook apps built from this code, at the
// same address (ceinstagram://open?url=, cefacebook://open?url=). Only those two apps have these schemes, so the native
// apps are never opened. When the app is not on the phone, or the phone did not open it, the page opens in the Browser
// with the filter it has there. In the Browser only; the site apps hand nothing over, so a page cannot go round.
//
// What stays in the Browser: the pages another site needs (signing in with Facebook or Instagram, share and comment
// boxes), help and business tools, link redirects, a post or an answer to a form, Back, Forward and Reload, a tab that is
// opened again as it was, and the addresses the Facebook app does not open (reels).
enum SiteHandoff {
    enum Site: String {
        case instagram, facebook
        var scheme: String { "ce" + rawValue }
    }

    /// Opens another app's address and says whether it opened. nil: nothing is handed over (the simulator tests, unless a
    /// test puts its own here).
    static var opener: ((URL, @escaping (Bool) -> Void) -> Void)? = BrowserViewController.underTest ? nil : { url, done in
        UIApplication.shared.open(url, options: [:], completionHandler: done)
    }

    /// Apps that did not open, until the Browser comes to the front again (one may have been installed meanwhile).
    static var missing: Set<Site> = []
    /// The last address handed over, and when: the same one coming straight back from another app opens here.
    private static var last: (url: URL, at: Date)?
    static let comesBackWithin: TimeInterval = 5

    static func handed(_ url: URL, now: Date = Date()) { last = (url, now) }
    static func cameStraightBack(_ url: URL, now: Date = Date()) -> Bool {
        guard let last else { return false }
        return last.url == url && now.timeIntervalSince(last.at) < comesBackWithin
    }
    static func reset() { missing = []; last = nil }

    private static let hosts: [String: Site] = [
        "instagram.com": .instagram, "www.instagram.com": .instagram, "m.instagram.com": .instagram,
        "facebook.com": .facebook, "www.facebook.com": .facebook, "m.facebook.com": .facebook, "web.facebook.com": .facebook,
        "touch.facebook.com": .facebook, "mbasic.facebook.com": .facebook, "fb.com": .facebook, "www.fb.com": .facebook,
    ]

    /// First parts of a path that belong to signing in, or to a box another site shows.
    private static let signIn: [Site: Set<String>] = [
        .instagram: ["accounts", "oauth", "challenge", "consent", "auth_platform", "api", "graphql", "web", "logging", "embed", "embed.js"],
        .facebook: ["dialog", "login", "login.php", "oauth", "x", "checkpoint", "recover", "two_factor", "two_step_verification", "reg", "r.php",
                    "plugins", "sharer", "sharer.php", "share.php", "connect", "privacy", "cookie", "logout.php", "auth_platform",
                    "tr", "ajax", "api", "nt", "si", "confirmemail.php", "device", "device.php", "consent", "gdpr"],
    ]
    private static let work: Set<String> = ["ads", "adsmanager", "business", "business_suite", "help", "policies", "legal", "terms.php", "developers"]

    static func site(of url: URL) -> Site? {
        guard ["http", "https"].contains(url.scheme?.lowercased() ?? ""), let host = url.host?.lowercased() else { return nil }
        return hosts[host]
    }

    /// A page for signing in, or one another site shows or opens for its own use.
    static func isSignIn(_ url: URL) -> Bool {
        guard let site = Self.site(of: url) else { return false }
        var parts = url.path.lowercased().split(separator: "/").map(String.init)
        // Facebook's versioned addresses: /v19.0/dialog/oauth
        if site == .facebook, let first = parts.first, first.range(of: "^v[0-9]+(\\.[0-9]+)?$", options: .regularExpression) != nil { parts.removeFirst() }
        guard let first = parts.first else { return false }
        if signIn[site]?.contains(first) == true { return true }
        return site == .instagram && parts.last == "embed" // a post's box on another site: /p/<id>/embed/
    }

    /// The app an address belongs to, or nil when it opens in the Browser. `from`: the page the tab is on now;
    /// `tapped`: a link the user tapped.
    static func site(for url: URL, from: URL? = nil, tapped: Bool = false) -> Site? {
        guard !Flavor.isSiteApp, let site = Self.site(of: url), !isSignIn(url), !Flavor.isWorkSurface(url) else { return nil }
        let first = url.path.lowercased().split(separator: "/").first.map(String.init) ?? ""
        if site == .facebook, work.contains(first) { return nil }
        // The Facebook app opens no reel; the Browser opens a named one, as before.
        if site == .facebook, Flavor.facebookHome(for: url, reels: true) != nil, Flavor.facebookHome(for: url, reels: false) == nil { return nil }
        // A step of signing in that has an address of its own: it follows a sign-in page by itself.
        if let from, isSignIn(from), !tapped, !first.isEmpty { return nil }
        if case .allow = Policy.decide(request: URLRequest(url: url), isMainFrame: true) { return site }
        return nil // stopped here, and recorded here, as before
    }

    static func link(_ url: URL, for site: Site) -> URL? {
        var parts = URLComponents()
        parts.scheme = site.scheme
        parts.host = "open"
        parts.queryItems = [URLQueryItem(name: "url", value: url.absoluteString)]
        return parts.url
    }

    /// Asks the phone to open the site's app at this address. false: nothing was asked.
    static func open(_ url: URL, in site: Site, _ done: @escaping (Bool) -> Void) -> Bool {
        guard let opener, !missing.contains(site), let link = Self.link(url, for: site) else { return false }
        handed(url)
        opener(link) { opened in
            DispatchQueue.main.async {
                if !opened { missing.insert(site) }
                done(opened)
            }
        }
        return true
    }
}
