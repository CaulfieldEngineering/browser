import Network
import UIKit
import WebKit

// The browser (prototype), laid out like Chrome on the iPhone: a top bar with back, the address pill (the site,
// centred, with share inside it) and a ••• menu; the page in a card with rounded bottom corners; a bottom toolbar of
// three labelled buttons, Ask HQ, New Tab and All Tabs. Tabs (Tabs.swift) are each a web view; a thin progress line
// under the top bar; swipe back and forward; pull to refresh; video in picture in picture and sound that keeps playing
// when the app is left (AppDelegate sets the audio session). Every navigation in every tab goes through Policy
// (Policy.swift); what it blocks shows a calm page in the card. No private mode, no downloads, no settings for DNS or
// proxies: it is only a browser.

enum Look {
    static let bg = UIColor(red: 0x14 / 255.0, green: 0x15 / 255.0, blue: 0x18 / 255.0, alpha: 1)
    /// The bars around the page, a step lighter than it, as Chrome's are.
    static let chrome = UIColor(red: 0x1d / 255.0, green: 0x1e / 255.0, blue: 0x22 / 255.0, alpha: 1)
    static let raised = UIColor(white: 1, alpha: 0.08)
    static let text = UIColor(red: 0xe3 / 255.0, green: 0xe4 / 255.0, blue: 0xe8 / 255.0, alpha: 1)
    static let muted = UIColor(red: 0x9a / 255.0, green: 0x9e / 255.0, blue: 0xa8 / 255.0, alpha: 1)
    static let faint = UIColor(red: 0x62 / 255.0, green: 0x66 / 255.0, blue: 0x6f / 255.0, alpha: 1)
    static let accent = UIColor(red: 0x6f / 255.0, green: 0xb7 / 255.0, blue: 0xa0 / 255.0, alpha: 1)
    static let line = UIColor(white: 1, alpha: 0.07)
}

final class BrowserViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, UITextFieldDelegate, UIGestureRecognizerDelegate {
    /// The open tab's web view, in the page card. Every tab's web view has this controller as its delegates.
    private var webView: WKWebView!
    private(set) var tabs: [Tab] = []
    private(set) var current: Tab!

    private let topBar = UIView()
    private let backButton = UIButton(type: .system)
    private let field = UITextField()
    private let shareInField = UIButton(type: .system)
    private let more = UIButton(type: .system)
    private let moreDot = UIView()
    private let cancel = UIButton(type: .system)
    private let progress = UIProgressView(progressViewStyle: .bar)
    /// The page card: the web view, the start page and the blocked page, rounded at the bottom.
    private let card = UIView()
    private let bottomBar = UIView()
    private let askHQ = UIButton(type: .system)
    private let newTabButton = UIButton(type: .system)
    private let allTabs = UIButton(type: .system)
    private let blocked = BlockedView()
    private let empty = UILabel()
    /// The Browser's start page (RecentSearches.swift): recent searches, a search box, the version.
    private lazy var startView = StartView()
    private let tabsView = TabsView()
    private let historyView = HistoryView()
    private var watches: [NSKeyValueObservation] = []

    /// Shown above the toolbar (in a site app, over the page above its tab bar), and in the menu, when the install page has a newer build. It asks iOS to install
    /// from the install page's manifest.
    private let updateButton = UIButton(type: .system)
    /// The little x beside it. It puts that version's capsule away; the menu's line and dot stay, and the next version
    /// shows the capsule again.
    private let updateClose = UIButton(type: .system)
    private static let dismissedBuildKey = "updateDismissedBuild"
    private var newerBuild = 0
    private var newerVersion: String?
    private static let installPage = Flavor.installPage
    /// HQ, the owner's own chat app, in Chrome's place for its assistant. Only this one app.
    private static let askHQURL = URL(string: "hq://chat")!

    override var preferredStatusBarStyle: UIStatusBarStyle { Flavor.isSiteApp && !topIsDark ? .darkContent : .lightContent }

    override func loadView() {
        view = UIView()
        view.backgroundColor = Look.chrome
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        makeTopBar()
        makeCard()
        makeBottomBar()
        makeOverlays()
        layout()
        checkForUpdate()
        HistoryStore.shared.monthlyClear() // ours, once a month on the 1st (HistoryStore.swift); never Joe's
        HistoryStore.shared.extraClearOnce() // the one extra clear of 2026-12-17, once, on this build's first run
        StartConfig.refresh { [weak self] in self?.startView.reload() }
        if !Flavor.isSiteApp { StartReturn.refresh() }
        NotificationCenter.default.addObserver(forName: HistoryStore.changed, object: nil, queue: .main) { [weak self] _ in
            guard let self, !self.startView.isHidden else { return }
            self.startView.reload()
        }
        // A page the guard finds plainly adult (web-guard.js): the calm page goes over it, on its own tab, with Back.
        NotificationCenter.default.addObserver(forName: InstagramFilter.pageBlocked, object: nil, queue: .main) { [weak self] note in
            guard let self, let web = note.object as? WKWebView else { return }
            web.stopLoading()
            HistoryRecorder.shared.failed(web, url: web.url, blocked: true)
            self.showBlocked("This page is not shown here", "It is an adult page. Go back, or search for something else.", web.url, in: web)
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.checkForUpdate()
            HistoryStore.shared.monthlyClear()
            StartConfig.refresh { self?.startView.reload() }
            if self?.startView.isHidden == false { self?.startView.reload() }
            self?.cameBack()
            if !Flavor.isSiteApp { StartReturn.refresh() }
        }
        // The Browser after time away: the start page greets (StartReturn.swift). Before the scene is active, so the
        // old page is not what shows first.
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            SiteHandoff.missing = [] // an app that did not open may be on the phone now
            guard !Flavor.isSiteApp, StartReturn.cameBack() else { return }
            self?.greetWithStartPage()
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.rememberPlace()
            self?.snapshotCurrent()
            self?.saveTabs()
            UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: Self.leftAtKey)
            if !Flavor.isSiteApp { StartReturn.noteLeft() }
        }
        // A page that did not open for want of a connection opens by itself when the connection is back.
        network.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            DispatchQueue.main.async { self?.retryIfWaiting() }
        }
        network.start(queue: .global(qos: .utility))

        // Under the app tests the app starts with one empty tab and loads nothing itself, so no launch load can land on
        // a test's page (main run 64). Only in a Debug build run by XCTest; the phone's Release build never does this.
        let restored = Self.underTest ? (tabs: [Tab(url: nil)], current: 0)
            : Self.tabsForLaunch(TabStore.load(), leftAt: UserDefaults.standard.double(forKey: Self.leftAtKey))
        UserDefaults.standard.removeObject(forKey: Self.leftAtKey) // read once; the next time away notes it again
        tabs = restored.tabs
        select(tabs[restored.current])
        // The Instagram app: one page, always Instagram; the address is not typed (Flavor.swift).
        if Flavor.isSiteApp {
            field.isEnabled = false
            if !Self.underTest && !(current.url.map(Flavor.isSiteHost) ?? false) { webView.load(URLRequest(url: Flavor.home)) }
            // Full window: no bars of ours. The page sits inside the safe area, so Instagram's header is below the
            // status bar and its tab bar's icons above the home indicator; the strip above and the strip below are
            // painted in the colour of Instagram's own header and tab bar, read from the page (matchStrips), so each
            // reads as one bar running to the edge, dark or light. Our menu (accounts, history, the filter's counts,
            // updates) opens on a two-finger tap anywhere; nothing of ours is drawn on the screen (Joe, 2026-12-18: "Let's
            // get rid of the three dots at the bottom. I don't mind the two-finger tap for a deeper menu"). A newer build
            // shows the Update capsule (with its x) over the page, as in the Facebook app, and the menu's Update line.
            topBar.isHidden = true
            bottomBar.isHidden = true
            view.insertSubview(topStrip, at: 0)
            view.insertSubview(bottomStrip, at: 0)
            for strip in [topStrip, bottomStrip] { strip.translatesAutoresizingMaskIntoConstraints = false; strip.backgroundColor = Self.igDefault(for: traitCollection) }
            NSLayoutConstraint.activate([
                topStrip.topAnchor.constraint(equalTo: view.topAnchor),
                topStrip.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
                topStrip.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                topStrip.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                bottomStrip.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
                bottomStrip.bottomAnchor.constraint(equalTo: view.bottomAnchor),
                bottomStrip.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                bottomStrip.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            ])
            stripTimer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in self?.matchStrips() }
            let twoFingers = UITapGestureRecognizer(target: self, action: #selector(showInstagramMenu))
            twoFingers.numberOfTouchesRequired = 2
            twoFingers.cancelsTouchesInView = false
            twoFingers.delegate = self
            card.addGestureRecognizer(twoFingers)
            // The YouTube app: the video playing when the app is left plays on (YouTube.swift).
            if Flavor.isYouTube { YouTubeApp.Background.shared.start() }
            if !Self.underTest {
                watchTimer = Timer.scheduledTimer(withTimeInterval: Self.watchEvery, repeats: true) { [weak self] _ in self?.watchPage() }
            }
        }
    }

    // MARK: - Coming back, and a page that stopped answering (the site apps)

    private static let leftAtKey = "leftAt"
    static let freshAfter: TimeInterval = 30 * 60

    /// The other site apps; the Instagram feed: end of file. `leftAt`: last in the background (seconds since 1970; 0 if never).
    static func isStale(leftAt: Double, now: Date = Date()) -> Bool {
        leftAt <= 0 || now.timeIntervalSince1970 - leftAt >= freshAfter
    }

    // MARK: - Why the page loaded (the site apps)

    /// Every time a site app's page is loaded as a whole (not Instagram changing its own address, which History already
    /// notes), one line goes to the mini PC with the reason, as a heartbeat whose state is "load:<reason>" (the phone's
    /// reports could not say why a page had loaded again). The reasons: start (the app opened), fresh (back after time
    /// away), crash (the page's process ended), hung (it stopped answering), pull (pulled down to refresh), menu (Reload
    /// in the menu), retry (a page that had not opened), following (the home feed sent to the Following feed), and what
    /// the page or the user did: back, reload (the page reloaded itself), link, form, page (another address by itself).
    /// Also counted on the phone as "load-<reason>". Beside them: "nav:back" for every Back or Forward, and "js:<what>"
    /// for what the page's scripts did (ig-tidy.js: top, a page put back at its top; feed, feed-tap, feed-addr, the home
    /// feed sent to the Following feed).
    private var loadReason: String? = "start"
    private var loadKind: String?
    private(set) var documentLoadCount = 0

    private func noteLoad() {
        documentLoadCount += 1
        let reason = loadReason ?? loadKind ?? "page"
        loadReason = nil
        loadKind = nil
        guard Flavor.isSiteApp, !Self.underTest else { return }
        FilterStats.shared.count("load-" + reason)
        Feed.shared.beat("load:" + reason)
    }

    /// The edge swipe for Back and Forward is off on a site app's home feed (and on only there): a sideways swipe on
    /// a picture that starts at the edge of the screen went Back or Forward instead, which loads another page.
    /// Everywhere else (a profile, a post, messages) the swipe goes back as before.
    private func setEdgeSwipe(_ web: WKWebView) {
        guard Flavor.isSiteApp else { return }
        let onHome = web.url.map(Flavor.isHome) ?? true
        if web.allowsBackForwardNavigationGestures == onHome { web.allowsBackForwardNavigationGestures = !onHome }
    }

    func cameBack() {
        lastAnswer = Date()
        unanswered = 0
        retryIfWaiting()
        #if INSTAGRAM_APP
        return backOnFeed()
        #else
        // The YouTube app's page stays as it is: what it was playing may still be playing.
        if Flavor.isInstagram || Flavor.isYouTube { UserDefaults.standard.removeObject(forKey: Self.leftAtKey); return }
        #endif
        guard Flavor.isSiteApp else { return }
        let left = UserDefaults.standard.double(forKey: Self.leftAtKey)
        UserDefaults.standard.removeObject(forKey: Self.leftAtKey) // once for each time away
        guard left > 0, Self.isStale(leftAt: left), presentedViewController == nil, current?.blocked == nil,
              let web = webView, let url = web.url, Flavor.isHome(url) else { return }
        FilterStats.shared.count("page-fresh")
        loadReason = "fresh"
        web.load(URLRequest(url: Flavor.home))
    }

    private let network = NWPathMonitor()

    /// The page that did not open (no connection, a timeout) is asked for again.
    func retryIfWaiting(manual: Bool = false) {
        guard let tab = current, let info = tab.blocked, info.calm, manual || info.automaticRetry, let web = webView else { return }
        tab.blocked = nil
        blocked.isHidden = true
        if manual { tab.recoveredAddresses.removeAll() }
        if !info.automaticRetry {
            web.stopLoading()
            tab.url = Self.recoveryAddress(info.retry ?? web.url ?? tab.url)
            tab.webView = nil
            loadReason = "retry"
            select(tab)
            return
        }
        if let url = info.retry ?? web.url ?? tab.url { loadReason = "retry"; web.load(URLRequest(url: url)) }
        updateBar()
    }

    /// A page that stopped answering. While a site app is in front, its page is asked a one-word question every few
    /// seconds. A page that is only busy still answers within a second or two; one that has not answered five times
    /// running, for 20 seconds, is stuck. It is counted ("page-hung", on the phone) and the page is made again where it
    /// was: a new web view, so the stuck process goes. A repeat at that address pauses until a manual retry. Not while a
    /// sheet of ours or the page's is up (a page waits on its own alert or file chooser), and not in the tests.
    static let watchEvery: TimeInterval = 4
    static let stuckAfter: TimeInterval = 20
    private var watchTimer: Timer?
    private var lastAnswer = Date()
    private var unanswered = 0

    private func watchPage() {
        guard UIApplication.shared.applicationState == .active, presentedViewController == nil, current?.blocked == nil, let web = webView, web.url != nil else {
            lastAnswer = Date()
            unanswered = 0
            return
        }
        if unanswered >= 5, Date().timeIntervalSince(lastAnswer) >= Self.stuckAfter { return remakeStuckPage() }
        unanswered += 1
        web.evaluateJavaScript("1") { [weak self, weak web] _, _ in
            guard let self, web === self.webView else { return }
            self.lastAnswer = Date()
            self.unanswered = 0
        }
    }

    func remakeStuckPage() {
        guard let tab = current, let old = webView else { return }
        FilterStats.shared.count("page-hung")
        let now = Date()
        lastAnswer = now
        unanswered = 0
        rememberPlace()
        tab.url = Self.recoveryAddress(old.url ?? tab.url)
        if !tab.recoveredAddresses.insert(tab.url!).inserted {
            old.stopLoading()
            pauseRecovery(at: tab.url!, in: old)
            return
        }
        loadReason = "hung"
        old.stopLoading()
        tab.webView = nil
        select(tab)
    }

    static func recoveryAddress(_ address: URL?) -> URL {
        guard let address, ["https", "http"].contains(address.scheme?.lowercased() ?? ""),
              !Flavor.isSiteApp || Flavor.isSiteHost(address),
              Policy.decide(request: URLRequest(url: address), isMainFrame: true) == .allow else { return Flavor.home }
        return address
    }

    /// Apply launch policy to the saved tabs before creating their web views.
    static func tabsForLaunch(_ saved: (tabs: [Tab], current: Int), leftAt: Double) -> (tabs: [Tab], current: Int) {
        let tab = saved.tabs[saved.current]
        if Flavor.isInstagram {
            let safe = recoveryAddress(tab.url)
            if safe != tab.url { tab.scrollPosition = nil }
            #if INSTAGRAM_APP
            if isFollowingFeed(safe), isFeedOld(leftAt: leftAt) { tab.scrollPosition = nil } // a new feed starts at its top
            #endif
            tab.url = safe
        } else if Flavor.isSiteApp, Flavor.isFacebook || Flavor.isYouTube || isStale(leftAt: leftAt) {
            // The Facebook app opens at Notifications; the YouTube app at YouTube's home, as YouTube's own app does
            // (a video from last time does not start by itself).
            tab.url = Flavor.home
        } else if !Flavor.isSiteApp {
            return startPageFirst(saved)
        }
        return saved
    }

    /// The Browser's launch: always the start page, in an empty tab saved or added. No saved tab is closed.
    static func startPageFirst(_ saved: (tabs: [Tab], current: Int)) -> (tabs: [Tab], current: Int) {
        if saved.tabs.indices.contains(saved.current), saved.tabs[saved.current].isStartPage { return saved }
        if let i = saved.tabs.lastIndex(where: \.isStartPage) { return (saved.tabs, i) }
        return (saved.tabs + [Tab(url: nil)], saved.tabs.count)
    }

    /// Back after time away (StartReturn): the start page tab is shown; what was over the page is put away.
    func greetWithStartPage() {
        guard !Flavor.isSiteApp else { return }
        if presentedViewController != nil { dismiss(animated: false) }
        view.endEditing(true)
        FilterStats.shared.count("start-return")
        if let tab = current, tab.isStartPage, tab.webView?.url == nil { return startView.reload() }
        if let empty = tabs.last(where: { $0.isStartPage && $0.webView?.url == nil }) { select(empty) } else { newTab() }
    }

    func rememberPlace() {
        guard Flavor.isInstagram, let tab = current, let web = webView, let address = web.url, tab.blocked == nil else { return }
        tab.url = address
        let scale = max(web.scrollView.zoomScale, 0.01)
        tab.scrollPosition = CGPoint(x: web.scrollView.contentOffset.x / scale, y: web.scrollView.contentOffset.y / scale)
    }

    private var restoringScroll: NSKeyValueObservation?
    private var restoreID: UUID?
    private var scrollRestoreDeadline = Date.distantPast
    private var pendingRestore: (web: WKWebView, address: URL, point: CGPoint)?

    func prepareRestore(_ tab: Tab, in web: WKWebView) {
        restoringScroll = nil
        restoreID = nil
        pendingRestore = nil
        if Flavor.isInstagram, let address = tab.url, let point = tab.scrollPosition {
            pendingRestore = (web, address, point)
        }
    }

    @objc private func userScrolled(_ gesture: UIPanGestureRecognizer) {
        guard gesture.state == .began || gesture.state == .changed else { return }
        pendingRestore = nil
        restoringScroll = nil
        restoreID = nil
        current?.scrollPosition = nil
    }

    /// A recreated document may grow in stages. Restore once it is tall enough, and yield to the first user gesture.
    private func restorePlace(in web: WKWebView) {
        guard let pending = pendingRestore, pending.web === web else { return }
        pendingRestore = nil
        guard let tab = tab(for: web), web.url == pending.address,
              pending.point.x.isFinite, pending.point.y.isFinite else { return }
        let point = pending.point
        let id = UUID()
        restoreID = id
        var applying = false
        scrollRestoreDeadline = Date().addingTimeInterval(10)
        let apply: () -> Void = { [weak self, weak web, weak tab] in
            guard let self, let web, let tab else { return }
            guard self.restoreID == id else { return }
            guard Date() < self.scrollRestoreDeadline, web === self.webView,
                  !web.scrollView.isTracking, !web.scrollView.isDragging else {
                self.restoringScroll = nil; self.restoreID = nil; tab.scrollPosition = nil; return
            }
            let scale = max(web.scrollView.zoomScale, 0.01)
            guard !applying, (web.scrollView.contentSize.height - web.scrollView.bounds.height) / scale >= point.y else { return }
            applying = true
            // Restore in the document. Setting only UIScrollView's offset is overwritten by WebKit's next layout.
            let x = Double(point.x), y = Double(point.y)
            web.evaluateJavaScript("scrollTo({left: \(x), top: \(y), behavior: 'instant'}); [scrollX, scrollY]") { [weak self, weak tab] value, _ in
                applying = false
                guard let self, let tab, self.restoreID == id else { return }
                guard let actual = value as? [Double], actual.count == 2,
                      abs(actual[0] - x) < 1, abs(actual[1] - y) < 1 else { return }
                tab.scrollPosition = nil
                self.restoringScroll = nil
                self.restoreID = nil
            }
        }
        restoringScroll = web.scrollView.observe(\.contentSize, options: [.new]) { [weak self, weak web] _, _ in
            guard let self, let web, web === self.webView else { return }
            apply()
        }
        apply()
    }

    private func pauseRecovery(at address: URL, in web: WKWebView) {
        showBlocked(BlockedInfo(title: "This page stopped responding", reason: "Try again to reopen this page.",
                                address: address.host ?? "", calm: true, retry: address, automaticRetry: false), in: web)
    }

    // MARK: - The Instagram app's frame: the strips by the status bar and the home indicator

    /// Painted in Instagram's header colour (top) and tab bar colour (bottom), read from the page.
    let topStrip = UIView(), bottomStrip = UIView()
    private var stripTimer: Timer?
    private var topIsDark = true

    /// Instagram's own colours before the page says: its dark header (about #0C1014) or white.
    static func igDefault(for traits: UITraitCollection) -> UIColor {
        traits.userInterfaceStyle == .light ? .white : UIColor(red: 12 / 255.0, green: 16 / 255.0, blue: 20 / 255.0, alpha: 1)
    }

    /// The colour behind the top and the bottom of the page: the first element with a background at each edge.
    static let edgeColours = """
    (() => { const pick = (y) => { let e = document.elementFromPoint(innerWidth / 2, y);
        while (e) { const c = getComputedStyle(e).backgroundColor; if (c && !/^(transparent|rgba\\(0, 0, 0, 0\\))$/.test(c)) return c; e = e.parentElement; }
        return getComputedStyle(document.documentElement).backgroundColor || getComputedStyle(document.body).backgroundColor; };
      return [pick(1), pick(innerHeight - 2)]; })()
    """

    /// "rgb(12, 16, 20)" or "rgba(...)" as a colour; nil for anything else or a transparent one.
    static func colour(css: String) -> UIColor? {
        let n = css.components(separatedBy: CharacterSet(charactersIn: "0123456789.").inverted).compactMap(Double.init)
        guard css.hasPrefix("rgb"), n.count >= 3, (n.count < 4 || n[3] > 0.5) else { return nil }
        return UIColor(red: n[0] / 255, green: n[1] / 255, blue: n[2] / 255, alpha: 1)
    }

    /// Reads Instagram's header and tab bar colours and paints the strips (and the status bar text to match).
    func matchStrips(_ done: (() -> Void)? = nil) {
        guard Flavor.isSiteApp, let web = webView, web.url != nil else { done?(); return }
        web.evaluateJavaScript(Self.edgeColours) { [weak self] result, _ in
            guard let self, let pair = result as? [String], pair.count == 2 else { done?(); return }
            if let top = Self.colour(css: pair[0]) { self.topStrip.backgroundColor = top; self.setTopDark(Self.isDark(top)) }
            if let bottom = Self.colour(css: pair[1]) { self.bottomStrip.backgroundColor = bottom; web.underPageBackgroundColor = bottom }
            done?()
        }
    }

    static func isDark(_ c: UIColor) -> Bool {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        c.getRed(&r, green: &g, blue: &b, alpha: &a)
        return 0.299 * r + 0.587 * g + 0.114 * b < 0.5
    }

    private func setTopDark(_ dark: Bool) {
        guard dark != topIsDark else { return }
        topIsDark = dark
        setNeedsStatusBarAppearanceUpdate()
    }

    override func traitCollectionDidChange(_ previous: UITraitCollection?) {
        super.traitCollectionDidChange(previous)
        guard Flavor.isSiteApp, previous?.userInterfaceStyle != traitCollection.userInterfaceStyle else { return }
        for strip in [topStrip, bottomStrip] { strip.backgroundColor = Self.igDefault(for: traitCollection) }
        setTopDark(traitCollection.userInterfaceStyle != .light)
        matchStrips()
    }

    // MARK: - The Instagram app's menu and accounts (Flavor.swift, Accounts.swift)

    /// The site app's menu, on a two-finger tap: a sheet in sections (SiteMenu.swift). History and the filter's
    /// counts are not on the menu; both are still kept on the phone, History still sent with the feed.
    @objc func showInstagramMenu() {
        guard presentedViewController == nil else { return }
        let menu = SiteMenuViewController(.init(
            hidePick: { [weak self] in self?.startHidePick() },
            reload: { [weak self] in self?.current?.recoveredAddresses.removeAll(); self?.loadReason = "menu"; self?.webView.reload() },
            pickAccount: { [weak self] account in self?.switchAccount(to: account) },
            seenChanged: { [weak self] in SeenPosts.tell(self?.webView) },
            update: newerVersion == nil ? nil : { [weak self] in self?.installUpdate() },
            newer: newerVersion,
            version: Self.myVersion,
            share: { [weak self] in self?.sharePage() },
            pictureInPicture: { [weak self] in self?.webView?.evaluateJavaScript(YouTubeApp.pictureInPictureScript, completionHandler: nil) }))
        let nav = UINavigationController(rootViewController: menu)
        nav.navigationBar.tintColor = SiteLook.accent
        if let sheet = nav.sheetPresentationController { sheet.detents = [.medium(), .large()]; sheet.prefersGrabberVisible = true }
        present(nav, animated: true)
    }

    func showAccounts() {
        let list = AccountsViewController()
        list.onPick = { [weak self] account in self?.switchAccount(to: account) }
        let nav = UINavigationController(rootViewController: list)
        nav.navigationBar.tintColor = SiteLook.accent
        if let sheet = nav.sheetPresentationController { sheet.detents = [.medium(), .large()]; sheet.prefersGrabberVisible = true }
        present(nav, animated: true)
    }

    /// Opens another account: a fresh page with that account's own data store, at Instagram's home.
    func switchAccount(to account: IGAccount) {
        Accounts.select(account.id)
        guard let tab = current else { return }
        tab.webView?.stopLoading()
        tab.webView = nil
        tab.url = Flavor.home
        tab.scrollPosition = nil
        select(tab)
    }

    /// The next picture or video tapped on the page is hidden and remembered (ig-filter.js, "hidden by hand"). The page
    /// gives no sign beyond a thin outline on the tapped picture for a moment; nothing is said afterwards.
    func startHidePick(in web: WKWebView? = nil) {
        (web ?? webView)?.evaluateJavaScript("document.dispatchEvent(new CustomEvent('igf-pick')); true", completionHandler: nil)
    }

    override func didReceiveMemoryWarning() {
        super.didReceiveMemoryWarning()
        // Background tabs give up their pages; each keeps its address and loads it again when opened.
        for tab in tabs where tab !== current { tab.webView = nil }
    }

    // MARK: - Updates

    private static var myVersion: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "" }
    private static var myBuild: Int { Int(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "") ?? 0 }

    /// Reads the install page's version.json; a higher build number shows the Update button and the menu's line.
    /// The TestFlight build (APPSTORE, set by .github/workflows/ios-testflight.yml) updates through TestFlight only, so it
    /// never looks at the install page.
    private func checkForUpdate() {
        #if APPSTORE
        return
        #endif
        guard !Self.underTest else { return }
        guard let url = URL(string: Self.installPage + "version.json") else { return }
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: request) { [weak self] data, _, _ in
            guard let data, let info = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let build = info["build"] as? Int, let version = info["version"] as? String else { return }
            DispatchQueue.main.async {
                guard let self else { return }
                self.applyUpdate(build: build, version: version)
            }
        }.resume()
    }

    func applyUpdate(build: Int, version: String) {
        newerVersion = build > Self.myBuild ? version : nil
        newerBuild = build
        updateButton.configuration?.title = "Update to \(version)"
        let dismissed = UserDefaults.standard.integer(forKey: Self.dismissedBuildKey) >= build
        // Every app shows the capsule for a newer build until its x is tapped; the site apps' menu has the Update line too.
        updateButton.isHidden = newerVersion == nil || dismissed
        updateClose.isHidden = updateButton.isHidden
        moreDot.isHidden = Flavor.hasSiteMenu || newerVersion == nil
    }

    /// Set when the app resigns active after an Update tap: iOS's install prompt took over, so the install was not refused.
    private var installPromptShown = false

    /// iOS gives no answer for an itms-services link. When installs are switched off on the phone (a device
    /// restriction), the tap silently does nothing. So: if iOS's install prompt has not taken the screen within a
    /// few seconds of the tap, say why instead of doing nothing.
    private func installUpdate() {
        let manifest = Self.installPage + "manifest.plist"
        guard let url = URL(string: "itms-services://?action=download-manifest&url=\(manifest)") else { return }
        installPromptShown = false
        let token = NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.installPromptShown = true
        }
        UIApplication.shared.open(url) { [weak self] opened in
            DispatchQueue.main.asyncAfter(deadline: .now() + (opened ? 4 : 0)) {
                NotificationCenter.default.removeObserver(token)
                guard let self, !self.installPromptShown else { return }
                self.showInstallsOff()
            }
        }
    }

    private func showInstallsOff() {
        let line = "Installs are switched off on this phone"
        if !updateButton.isHidden {
            // Said on the capsule itself, then back to its own title.
            let title = updateButton.configuration?.title
            updateButton.configuration?.title = line
            DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
                guard let self, self.updateButton.configuration?.title == line else { return }
                self.updateButton.configuration?.title = title
            }
        } else {
            let a = UIAlertController(title: line, message: nil, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "OK", style: .default))
            present(a, animated: true)
        }
    }

    // MARK: - Building

    private static func symbol(_ name: String, _ size: CGFloat = 19) -> UIImage? {
        UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(pointSize: size, weight: .regular))
    }

    private func makeTopBar() {
        topBar.backgroundColor = Look.chrome

        backButton.setImage(Self.symbol("arrow.left"), for: .normal)
        backButton.tintColor = Look.text
        backButton.accessibilityLabel = "Back"
        backButton.addTarget(self, action: #selector(goBack), for: .touchUpInside)

        field.delegate = self
        field.backgroundColor = Look.raised
        field.layer.cornerRadius = 20
        field.layer.cornerCurve = .continuous
        field.textColor = Look.text
        field.tintColor = Look.accent
        field.font = .systemFont(ofSize: 16)
        field.attributedPlaceholder = NSAttributedString(string: "Search or type URL", attributes: [.foregroundColor: Look.muted])
        field.textAlignment = .center
        field.keyboardType = .webSearch
        field.returnKeyType = .go
        field.autocapitalizationType = .none
        field.autocorrectionType = .no
        field.spellCheckingType = .no
        field.smartDashesType = .no
        field.smartQuotesType = .no
        field.clearButtonMode = .whileEditing
        field.enablesReturnKeyAutomatically = true
        field.accessibilityLabel = "Address"
        setFieldInsets(editing: false)

        // Share, inside the pill on its right (at rest).
        shareInField.setImage(Self.symbol("square.and.arrow.up", 15), for: .normal)
        shareInField.tintColor = Look.muted
        shareInField.accessibilityLabel = "Share"
        shareInField.frame = CGRect(x: 4, y: 0, width: 40, height: 40)
        shareInField.addTarget(self, action: #selector(sharePage), for: .touchUpInside)
        // In a fixed-width holder: UITextField sizes a bare button down to its icon, which put it against the text.
        let shareHolder = UIView(frame: CGRect(x: 0, y: 0, width: 48, height: 40))
        shareHolder.addSubview(shareInField)
        shareHolder.widthAnchor.constraint(equalToConstant: 48).isActive = true
        shareHolder.heightAnchor.constraint(equalToConstant: 40).isActive = true
        field.rightView = shareHolder
        field.rightViewMode = .unlessEditing

        more.setImage(Self.symbol("ellipsis"), for: .normal)
        more.tintColor = Look.text
        more.accessibilityLabel = "More"
        more.showsMenuAsPrimaryAction = true
        more.menu = UIMenu(children: [UIDeferredMenuElement.uncached { [weak self] done in done(self?.menuItems() ?? []) }])
        moreDot.backgroundColor = Look.accent
        moreDot.layer.cornerRadius = 3.5
        moreDot.isHidden = true
        moreDot.isUserInteractionEnabled = false

        cancel.setTitle("Cancel", for: .normal)
        cancel.titleLabel?.font = .systemFont(ofSize: 16)
        cancel.tintColor = Look.text
        cancel.isHidden = true
        cancel.addTarget(self, action: #selector(cancelEditing), for: .touchUpInside)
        cancel.setContentHuggingPriority(.required, for: .horizontal)

        progress.progressTintColor = Look.accent
        progress.trackTintColor = .clear
        progress.isHidden = true
    }

    private func setFieldInsets(editing: Bool) {
        // At rest the left matches the share button on the right, so the site sits in the middle.
        field.leftView = UIView(frame: CGRect(x: 0, y: 0, width: editing ? 14 : 48, height: 1))
        field.leftViewMode = .always
    }

    private func makeCard() {
        card.backgroundColor = Flavor.isSiteApp ? .clear : Look.bg
        card.layer.cornerRadius = Flavor.isSiteApp ? 0 : 18
        card.layer.cornerCurve = .continuous
        card.layer.maskedCorners = [.layerMinXMaxYCorner, .layerMaxXMaxYCorner]
        card.clipsToBounds = true
    }

    /// Icon over a small label, as in Chrome's toolbar.
    private static func toolLook(_ image: UIImage?, _ title: String) -> UIButton.Configuration {
        var look = UIButton.Configuration.plain()
        look.image = image
        look.imagePlacement = .top
        look.imagePadding = 4
        look.baseForegroundColor = Look.text
        var text = AttributedString(title)
        text.font = .systemFont(ofSize: 11, weight: .medium)
        look.attributedTitle = text
        look.contentInsets = NSDirectionalEdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4)
        return look
    }

    /// The All Tabs icon: the count in a rounded square.
    private static func countImage(_ n: Int) -> UIImage {
        let size = CGSize(width: 24, height: 24)
        return UIGraphicsImageRenderer(size: size).image { _ in
            let path = UIBezierPath(roundedRect: CGRect(x: 1.5, y: 1.5, width: 21, height: 21), cornerRadius: 5.5)
            path.lineWidth = 1.8
            Look.text.setStroke()
            path.stroke()
            let text = (n > 99 ? ":)" : "\(n)") as NSString
            let attrs: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 12, weight: .semibold), .foregroundColor: Look.text]
            let s = text.size(withAttributes: attrs)
            text.draw(at: CGPoint(x: (size.width - s.width) / 2, y: (size.height - s.height) / 2), withAttributes: attrs)
        }.withRenderingMode(.alwaysOriginal)
    }

    private func makeBottomBar() {
        bottomBar.backgroundColor = Look.chrome

        askHQ.configuration = Self.toolLook(Self.symbol("bubble.left", 20), "Ask HQ")
        askHQ.addAction(UIAction { _ in UIApplication.shared.open(Self.askHQURL) }, for: .touchUpInside)

        newTabButton.configuration = Self.toolLook(Self.symbol("plus.circle", 20), "New Tab")
        newTabButton.addAction(UIAction { [weak self] _ in self?.newTab(focus: true) }, for: .touchUpInside)

        allTabs.configuration = Self.toolLook(Self.countImage(1), "All Tabs")
        allTabs.addTarget(self, action: #selector(showTabs), for: .touchUpInside)
        // A long press: New Tab, Close This Tab.
        allTabs.menu = UIMenu(children: [
            UIAction(title: "New Tab", image: UIImage(systemName: "plus.square.on.square")) { [weak self] _ in self?.newTab(focus: true) },
            UIAction(title: "Close This Tab", image: UIImage(systemName: "xmark"), attributes: .destructive) { [weak self] _ in
                if let tab = self?.current { self?.close(tab) }
            },
        ])
        allTabs.showsMenuAsPrimaryAction = false
    }

    private func makeOverlays() {
        empty.text = Flavor.isSiteApp ? "\(Flavor.name) \(Self.myVersion)" : "Search or type an address above.\n\nBrowser \(Self.myVersion)"
        empty.textColor = Look.faint
        empty.font = .systemFont(ofSize: 15)
        empty.textAlignment = .center
        empty.numberOfLines = 0

        var look = UIButton.Configuration.filled()
        look.baseBackgroundColor = Look.accent
        look.baseForegroundColor = Look.bg
        look.cornerStyle = .capsule
        look.contentInsets = NSDirectionalEdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16)
        updateButton.configuration = look
        updateButton.isHidden = true
        updateButton.accessibilityIdentifier = "update"
        updateButton.addAction(UIAction { [weak self] _ in self?.installUpdate() }, for: .touchUpInside)

        var closeLook = UIButton.Configuration.filled()
        closeLook.baseBackgroundColor = UIColor.black.withAlphaComponent(0.55)
        closeLook.baseForegroundColor = .white
        closeLook.cornerStyle = .capsule
        closeLook.image = UIImage(systemName: "xmark", withConfiguration: UIImage.SymbolConfiguration(pointSize: 11, weight: .semibold))
        closeLook.contentInsets = NSDirectionalEdgeInsets(top: 8, leading: 8, bottom: 8, trailing: 8)
        updateClose.configuration = closeLook
        updateClose.isHidden = true
        updateClose.accessibilityLabel = "Hide the update button"
        updateClose.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            UserDefaults.standard.set(self.newerBuild, forKey: Self.dismissedBuildKey)
            self.updateButton.isHidden = true
            self.updateClose.isHidden = true
        }, for: .touchUpInside)

        blocked.isHidden = true
        blocked.onBack = { [weak self] in self?.leaveBlocked() }
        blocked.onRetry = { [weak self] in self?.retryIfWaiting(manual: true) }

        tabsView.isHidden = true
        tabsView.onSelect = { [weak self] tab in
            self?.select(tab)
            self?.hideTabs()
        }
        tabsView.onClose = { [weak self] tab in
            guard let self else { return }
            self.close(tab)
            self.tabsView.current = self.current
            if self.tabsView.tabs.isEmpty { self.hideTabs() }
        }
        tabsView.onNew = { [weak self] in
            self?.hideTabs()
            self?.newTab(focus: true)
        }
        tabsView.onDone = { [weak self] in self?.hideTabs() }

        historyView.isHidden = true
        historyView.onDone = { [weak self] in self?.hideHistory() }
        historyView.onOpen = { [weak self] url in
            self?.hideHistory()
            self?.go(to: url)
        }
        startView.isHidden = true
        startView.onOpen = { [weak self] url in self?.go(to: url) }
        historyView.onOpenInNewTab = { [weak self] url in
            self?.hideHistory()
            self?.open(external: url)
        }
    }

    private func layout() {
        let row = UIStackView(arrangedSubviews: [backButton, field, more, cancel])
        row.spacing = 4
        row.alignment = .center
        // Ask HQ opens the owner's own HQ app; a reviewer or tester does not have it, so the button
        // would do nothing. The App Store and TestFlight build leaves it out.
        #if APPSTORE
        let tools = UIStackView(arrangedSubviews: [newTabButton, allTabs])
        #elseif INSTAGRAM_APP || FACEBOOK_APP
        // The Instagram app: Instagram's own bar does the work; no toolbar of ours under it.
        let tools = UIStackView(arrangedSubviews: [])
        #else
        let tools = UIStackView(arrangedSubviews: [askHQ, newTabButton, allTabs])
        #endif
        tools.distribution = .fillEqually

        for v in [topBar, row, progress, card, empty, blocked, bottomBar, tools, updateButton, updateClose, tabsView, historyView, moreDot] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
        }
        view.addSubview(card)
        view.addSubview(topBar)
        topBar.addSubview(row)
        topBar.addSubview(progress)
        card.addSubview(empty)
        if !Flavor.isSiteApp {
            startView.translatesAutoresizingMaskIntoConstraints = false
            card.addSubview(startView)
            NSLayoutConstraint.activate([
                startView.topAnchor.constraint(equalTo: card.topAnchor),
                startView.bottomAnchor.constraint(equalTo: card.bottomAnchor),
                startView.leadingAnchor.constraint(equalTo: card.leadingAnchor),
                startView.trailingAnchor.constraint(equalTo: card.trailingAnchor),
            ])
        }
        card.addSubview(blocked)
        view.addSubview(bottomBar)
        bottomBar.addSubview(tools)
        view.addSubview(updateButton)
        view.addSubview(updateClose)
        view.addSubview(moreDot)
        view.addSubview(tabsView)
        view.addSubview(historyView)

        NSLayoutConstraint.activate([
            topBar.topAnchor.constraint(equalTo: view.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            row.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 4),
            row.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 6),
            row.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -6),
            row.bottomAnchor.constraint(equalTo: topBar.bottomAnchor, constant: -8),
            backButton.widthAnchor.constraint(equalToConstant: 44),
            backButton.heightAnchor.constraint(equalToConstant: 44),
            more.widthAnchor.constraint(equalToConstant: 44),
            more.heightAnchor.constraint(equalToConstant: 44),
            field.heightAnchor.constraint(equalToConstant: 40),
            moreDot.widthAnchor.constraint(equalToConstant: 7),
            moreDot.heightAnchor.constraint(equalToConstant: 7),
            moreDot.topAnchor.constraint(equalTo: more.topAnchor, constant: 10),
            moreDot.trailingAnchor.constraint(equalTo: more.trailingAnchor, constant: -8),

            progress.leadingAnchor.constraint(equalTo: topBar.leadingAnchor),
            progress.trailingAnchor.constraint(equalTo: topBar.trailingAnchor),
            progress.bottomAnchor.constraint(equalTo: topBar.bottomAnchor),
            progress.heightAnchor.constraint(equalToConstant: 2),

            card.topAnchor.constraint(equalTo: Flavor.isSiteApp ? view.safeAreaLayoutGuide.topAnchor : topBar.bottomAnchor),
            card.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            card.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            card.bottomAnchor.constraint(equalTo: Flavor.isSiteApp ? view.safeAreaLayoutGuide.bottomAnchor : bottomBar.topAnchor, constant: 0),

            bottomBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bottomBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottomBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            tools.topAnchor.constraint(equalTo: bottomBar.topAnchor, constant: Flavor.isSiteApp ? 0 : 4),
            tools.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 8),
            tools.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -8),
            tools.heightAnchor.constraint(equalToConstant: Flavor.isSiteApp ? 0 : 52),
            tools.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),

            updateButton.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            updateButton.bottomAnchor.constraint(equalTo: Flavor.isSiteApp ? view.safeAreaLayoutGuide.bottomAnchor : card.bottomAnchor, constant: Flavor.isSiteApp ? -64 : -14),
            updateClose.leadingAnchor.constraint(equalTo: updateButton.trailingAnchor, constant: 8),
            updateClose.centerYAnchor.constraint(equalTo: updateButton.centerYAnchor),
            updateClose.widthAnchor.constraint(equalTo: updateClose.heightAnchor),

            empty.centerYAnchor.constraint(equalTo: card.centerYAnchor),
            empty.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 32),
            empty.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -32),
            blocked.topAnchor.constraint(equalTo: card.topAnchor),
            blocked.bottomAnchor.constraint(equalTo: card.bottomAnchor),
            blocked.leadingAnchor.constraint(equalTo: card.leadingAnchor),
            blocked.trailingAnchor.constraint(equalTo: card.trailingAnchor),
            tabsView.topAnchor.constraint(equalTo: view.topAnchor),
            tabsView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            tabsView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            tabsView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            historyView.topAnchor.constraint(equalTo: view.topAnchor),
            historyView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            historyView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            historyView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
        #if YOUTUBE_APP
        YouTubePage.fillToTheBottom(card, in: view)
        #endif
    }

    /// The Browser's ••• menu, built each time it opens. Only the Browser's own items: what belongs to one site's app is
    /// in that app's menu (SiteMenu.swift). Internal for the simulator tests (MenuTests).
    func menuItems() -> [UIMenuElement] {
        guard let web = webView else { return [] }
        let forward = UIAction(title: "Forward", image: UIImage(systemName: "arrow.right"), attributes: web.canGoForward ? [] : .disabled) { [weak self] _ in
            self?.webView.goForward()
        }
        let reload = web.isLoading
            ? UIAction(title: "Stop", image: UIImage(systemName: "xmark")) { [weak self] _ in self?.webView.stopLoading() }
            : UIAction(title: "Reload", image: UIImage(systemName: "arrow.clockwise"), attributes: web.url == nil ? .disabled : []) { [weak self] _ in self?.webView.reload() }
        let newTab = UIAction(title: "New Tab", image: UIImage(systemName: "plus.square.on.square")) { [weak self] _ in self?.newTab(focus: true) }
        let closeTab = UIAction(title: "Close Tab", image: UIImage(systemName: "xmark.square"), attributes: .destructive) { [weak self] _ in
            if let tab = self?.current { self?.close(tab) }
        }
        let history = UIAction(title: "History", image: UIImage(systemName: "clock.arrow.circlepath")) { [weak self] _ in self?.showHistory() }
        let share = UIAction(title: "Share", image: UIImage(systemName: "square.and.arrow.up"), attributes: web.url == nil ? .disabled : []) { [weak self] _ in
            self?.sharePage()
        }
        var about: [UIMenuElement] = [UIAction(title: "\(Flavor.name) \(Self.myVersion)", attributes: .disabled) { _ in }]
        if let newer = newerVersion {
            about.append(UIAction(title: "Update to \(newer)", image: UIImage(systemName: "arrow.down.circle")) { [weak self] _ in self?.installUpdate() })
        }
        // The Instagram app is one page: no tabs in its menu.
        if Flavor.isSiteApp {
            return [
                UIMenu(options: .displayInline, children: [forward, reload]),
                UIMenu(options: .displayInline, children: [history]),
                UIMenu(options: .displayInline, children: [share]),
                UIMenu(options: .displayInline, children: about),
            ]
        }
        return [
            UIMenu(options: .displayInline, children: [forward, reload]),
            UIMenu(options: .displayInline, children: [newTab, closeTab]),
            UIMenu(options: .displayInline, children: [history]),
            UIMenu(options: .displayInline, children: [share]),
            UIMenu(options: .displayInline, children: about),
        ]
    }

    // The two-finger tap works alongside the page's own touches.
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    // MARK: - Tabs

    /// Opens a tab: its web view (made now if it has none, loading its address) goes in the card, the bars follow it.
    /// A Debug build run by XCTest (the simulator tests). Release builds compile this to false.
    static let underTest: Bool = {
        #if DEBUG
        return ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil
        #else
        return false
        #endif
    }()

    private func select(_ tab: Tab) {
        if let old = current, old !== tab { snapshotCurrent() }
        current = tab
        tab.lastUsed = Date()
        let web = tab.webView ?? makeWebView()
        if tab.webView == nil {
            tab.webView = web
            prepareRestore(tab, in: web)
            if let url = tab.url {
                tab.stays = SiteHandoff.site(of: url) // a tab opened again shows what it had
                web.load(URLRequest(url: url))
            }
        }
        if webView !== web {
            webView?.removeFromSuperview()
            webView = web
            web.translatesAutoresizingMaskIntoConstraints = false
            card.insertSubview(web, at: 0)
            NSLayoutConstraint.activate([
                web.topAnchor.constraint(equalTo: card.topAnchor),
                web.bottomAnchor.constraint(equalTo: card.bottomAnchor),
                web.leadingAnchor.constraint(equalTo: card.leadingAnchor),
                web.trailingAnchor.constraint(equalTo: card.trailingAnchor),
            ])
            watch()
        }
        if let b = tab.blocked { blocked.show(title: b.title, reason: b.reason, address: b.address, calm: b.calm, retry: b.calm) } else { blocked.isHidden = true }
        progress.isHidden = true
        progress.progress = 0
        updateBar()
        saveTabs()
    }

    /// A link from another app (HQ, Blocks), in a tab of its own.
    func open(external url: URL) {
        loadViewIfNeeded()
        // A site app keeps its one page: a link handed to it opens there, at its top, and coming back does not replace it.
        if Flavor.isSiteApp, let web = webView {
            UserDefaults.standard.removeObject(forKey: Self.leftAtKey)
            current?.blocked = nil
            current?.scrollPosition = nil
            blocked.isHidden = true
            loadReason = "link"
            web.load(URLRequest(url: url))
            return
        }
        // Instagram's and Facebook's own addresses open in their own apps (SiteHandoff.swift), with no tab left behind.
        guard !SiteHandoff.cameStraightBack(url), let site = SiteHandoff.site(for: url) else {
            return openInTab(url, stays: SiteHandoff.site(of: url))
        }
        whenActive { [weak self] in
            guard let self else { return }
            let asked = SiteHandoff.open(url, in: site) { [weak self] opened in if !opened { self?.openInTab(url, stays: site) } }
            if !asked { self.openInTab(url, stays: site) }
        }
    }

    /// Now, or as soon as the app is in front: a link from another app arrives just before it is.
    private func whenActive(_ then: @escaping () -> Void) {
        if UIApplication.shared.applicationState == .active { return then() }
        var token: NSObjectProtocol?
        token = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            if let seen = token { NotificationCenter.default.removeObserver(seen) }
            token = nil
            then()
        }
    }

    /// A page of Instagram or Facebook about to load in the Browser: opened in its own app instead. true when the app was
    /// asked; the page then loads here only if the app did not open.
    private func handOver(_ action: WKNavigationAction, in web: WKWebView) -> Bool {
        guard !Flavor.isSiteApp, SiteHandoff.opener != nil, action.targetFrame?.isMainFrame ?? true,
              action.navigationType != .backForward, action.navigationType != .reload,
              (action.request.httpMethod ?? "GET").uppercased() == "GET", let url = action.request.url,
              UIApplication.shared.applicationState == .active else { return false }
        let tab = self.tab(for: web)
        let tapped = action.navigationType == .linkActivated || tab?.asked == url
        tab?.asked = nil
        if tapped { tab?.stays = nil }
        guard let site = SiteHandoff.site(for: url, from: web.backForwardList.currentItem?.url, tapped: tapped), tab?.stays != site else { return false }
        let request = action.request, newWindow = action.targetFrame == nil
        let asked = SiteHandoff.open(url, in: site) { [weak self, weak web, weak tab] opened in
            guard let self, let web, let tab, self.tab(for: web) === tab else { return }
            guard opened else {
                if newWindow { return self.openInTab(url, stays: site) }
                tab.stays = site
                web.load(request)
                return
            }
            tab.url = web.backForwardList.currentItem?.url // the page it is still on, or none
            // A tab made for this page alone goes, back to the page that opened it.
            if web.backForwardList.currentItem == nil, !(web.url.map(HistoryRecorder.isWeb) ?? false), let opener = tab.opener, self.tabs.contains(where: { $0 === opener }) {
                let wasCurrent = tab === self.current
                self.remove(tab)
                if wasCurrent { self.current = nil; self.select(opener) } else { self.saveTabs() }
                return
            }
            self.updateBar()
            self.saveTabs()
        }
        // The app that opens it records it. If it does not open, the load here is noted as any other.
        if asked { HistoryRecorder.shared.handedOver(web, url: url) }
        return asked
    }

    /// An address the user asked for here: typed, or a row of History or of the start page.
    func go(to url: URL) {
        current.stays = nil
        current.asked = url
        webView.load(URLRequest(url: url))
    }

    private func openInTab(_ url: URL, stays: SiteHandoff.Site? = nil) {
        // An empty start page tab in front (as after time away) takes the link; else a new tab.
        if !(current?.isStartPage == true && webView?.url == nil && webView?.isLoading == false) { newTab() }
        current.stays = stays
        webView.load(URLRequest(url: url))
    }

    /// A new tab, opened. With no address it is the start page, with the address field ready to type in.
    @discardableResult
    private func newTab(webView made: WKWebView? = nil, focus: Bool = false) -> Tab {
        if tabs.count >= TabStore.cap, let oldest = tabs.filter({ $0 !== current }).min(by: { $0.lastUsed < $1.lastUsed }) {
            remove(oldest)
        }
        let tab = Tab()
        tab.webView = made
        let at = (tabs.firstIndex { $0 === current } ?? tabs.count - 1) + 1
        tabs.insert(tab, at: min(max(at, 0), tabs.count))
        select(tab)
        // The Browser's start page keeps the keyboard down so its recent searches are in view; its own box is under them.
        if focus && (Flavor.isSiteApp || !StartConfig.recentSearchesOn) { DispatchQueue.main.async { self.field.becomeFirstResponder() } }
        return tab
    }

    private func remove(_ tab: Tab) {
        tab.webView?.stopLoading()
        tab.webView = nil
        TabStore.removeSnapshot(for: tab.id)
        tabs.removeAll { $0 === tab }
    }

    /// Closes a tab; closing the open one opens its neighbour, and closing the last leaves a fresh start page.
    private func close(_ tab: Tab) {
        let index = tabs.firstIndex { $0 === tab } ?? 0
        let wasCurrent = tab === current
        remove(tab)
        if tabs.isEmpty {
            current = nil
            newTab()
        } else if wasCurrent {
            current = nil
            select(tabs[min(index, tabs.count - 1)])
        } else {
            updateBar()
            saveTabs()
        }
    }

    private func saveTabs() {
        TabStore.save(tabs, current: current)
    }

    /// The open tab's picture for the overview, kept small, and on disk for the next launch.
    private func snapshotCurrent(then done: (() -> Void)? = nil) {
        guard let tab = current, let web = webView, web.url != nil, web.bounds.width > 0 else { done?(); return }
        let config = WKSnapshotConfiguration()
        config.snapshotWidth = NSNumber(value: 360)
        web.takeSnapshot(with: config) { image, _ in
            if let image {
                tab.snapshot = image
                TabStore.saveSnapshot(image, for: tab.id)
            }
            done?()
        }
    }

    @objc private func showTabs() {
        field.resignFirstResponder()
        snapshotCurrent { [weak self] in
            guard let self else { return }
            self.tabsView.tabs = self.tabs
            self.tabsView.current = self.current
            self.tabsView.alpha = 0
            self.tabsView.isHidden = false
            self.tabsView.reload()
            UIView.animate(withDuration: 0.2) { self.tabsView.alpha = 1 }
        }
    }

    private func hideTabs() {
        UIView.animate(withDuration: 0.2, animations: { self.tabsView.alpha = 0 }, completion: { _ in self.tabsView.isHidden = true })
    }

    // MARK: - History (History/)

    private func showHistory() {
        field.resignFirstResponder()
        historyView.reload()
        historyView.alpha = 0
        historyView.isHidden = false
        UIView.animate(withDuration: 0.2) { self.historyView.alpha = 1 }
    }

    private func hideHistory() {
        UIView.animate(withDuration: 0.2, animations: { self.historyView.alpha = 0 }, completion: { _ in self.historyView.isHidden = true })
    }

    private func tab(for web: WKWebView) -> Tab? { tabs.first { $0.webView === web } }

    // MARK: - A tab's web view

    /// A tab's web view. A page that opens a window hands its own configuration (`given`), which must be used.
    func makeWebView(_ given: WKWebViewConfiguration? = nil) -> WKWebView { // internal for the simulator tests
        let config = given ?? WKWebViewConfiguration()
        // Never a private (non-persistent) store. The Instagram app: the open account's own store (Accounts.swift).
        if given == nil { config.websiteDataStore = Flavor.isSiteApp ? Accounts.store(for: Accounts.current) : .default() }
        config.allowsInlineMediaPlayback = true
        // No autoplay in the Browser: a video plays only when tapped, and is judged as it plays (web-guard.js). The
        // site apps keep their own players as they were.
        if !Flavor.isSiteApp { config.mediaTypesRequiringUserActionForPlayback = .all }
        // Picture in picture: WebKit's own, from a video's controls or on leaving the app while a video plays, as in
        // Safari.
        config.allowsPictureInPictureMediaPlayback = true
        config.preferences.isFraudulentWebsiteWarningEnabled = true
        config.defaultWebpagePreferences.preferredContentMode = .mobile
        // The YouTube app: a Safari user agent, so Google's sign-in takes the app as a browser and YouTube serves the
        // page it serves Safari.
        if Flavor.isYouTube { config.applicationNameForUserAgent = "Version/18.0 Mobile/15E148 Safari/604.1" }
        let web = WKWebView(frame: .zero, configuration: config)
        if Flavor.isYouTube { YouTubeApp.Background.shared.webView = web }
        HistoryRecorder.shared.attach(web) // every page it opens goes in History and the feed
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        // No long-press previews in the site apps: holding a story or a reel is Instagram's own gesture (pause), and
        // a preview is a second page.
        // In the Browser too: a long-press preview is a page outside the guard.
        web.allowsLinkPreview = false
        web.isOpaque = false
        // The Instagram app: Instagram's own page colour (WebKit's default), dark or light; the Browser: ours.
        if !Flavor.isSiteApp {
            web.backgroundColor = Look.bg
            web.underPageBackgroundColor = Look.bg
            web.scrollView.backgroundColor = Look.bg
        }
        web.scrollView.keyboardDismissMode = .interactive

        let refresh = UIRefreshControl()
        refresh.tintColor = Look.muted
        refresh.addTarget(self, action: #selector(pulled), for: .valueChanged)
        web.scrollView.refreshControl = refresh
        SearchBlock.attach(to: web)
        GoogleHistory.attach(to: web) // Google's past searches cannot be deleted here (GoogleHistory.swift)
        SafeSearch.attach(to: web) // the same on the network: no request turns SafeSearch off (SafeSearch.swift)
        RedditRules.attach(to: web) // on Reddit's pages no picture or video is ever asked for (Reddit.swift)
        InstagramFilter.attach(to: web) // suggestive posts and Reels on instagram.com are removed (Filter/)
        AttemptLock.shared.attach(web) // trying tightens it: text only, audio only on YouTube, for the hour (Filter/AttemptLock.swift)
        web.scrollView.panGestureRecognizer.addTarget(self, action: #selector(userScrolled(_:)))
        return web
    }

    private func watch() {
        watches = [
            webView.observe(\.estimatedProgress, options: [.new]) { [weak self] _, _ in self?.updateProgress() },
            webView.observe(\.isLoading, options: [.new]) { [weak self] _, _ in self?.updateBar() },
            webView.observe(\.canGoBack, options: [.new]) { [weak self] _, _ in self?.updateBar() },
            webView.observe(\.canGoForward, options: [.new]) { [weak self] _, _ in self?.updateBar() },
            webView.observe(\.url, options: [.new]) { [weak self] web, _ in
                // A search page that switches to its image tab without navigating (pushState) is stopped here.
                if let url = web.url, SearchBlock.isMediaSearch(url) {
                    web.stopLoading()
                    self?.showBlocked(SearchBlock.title, SearchBlock.reason, url, in: web)
                } else if let url = web.url, SearchBlock.isSuggestiveSearch(url) {
                    web.stopLoading()
                    self?.showBlocked(SearchBlock.termTitle, SearchBlock.termReason, url, in: web)
                } else if let url = web.url, let safe = SafeSearch.enforce(url) {
                    // A search page that changes its own address (pushState) to one without SafeSearch: loaded with it.
                    web.stopLoading()
                    web.load(URLRequest(url: safe))
                } else if let url = web.url, let why = SafeSearch.blocked(url) {
                    web.stopLoading()
                    self?.showBlocked(why.title, why.reason, url, in: web)
                }
                self?.setEdgeSwipe(web)
                self?.updateBar()
            },
            webView.observe(\.title, options: [.new]) { [weak self] web, _ in self?.tab(for: web)?.title = web.title ?? "" },
        ]
    }

    // MARK: - The bars

    private func updateBar() {
        guard let web = webView else { return }
        backButton.isEnabled = web.canGoBack || !blocked.isHidden
        backButton.tintColor = backButton.isEnabled ? Look.text : Look.faint
        shareInField.isHidden = web.url == nil || !blocked.isHidden
        let onStart = web.url == nil && blocked.isHidden
        if Flavor.isSiteApp {
            empty.isHidden = !onStart
        } else {
            empty.isHidden = true
            if onStart && startView.isHidden { startView.reload() }
            startView.isHidden = !onStart
        }
        if !field.isEditing { field.text = Self.shortAddress(web.url) }
        if let url = web.url, url.scheme == "https" || url.scheme == "http", current.url != url {
            if pendingRestore?.address != url { current.scrollPosition = nil; restoringScroll = nil; restoreID = nil }
            current.url = url
            saveTabs()
        }
        allTabs.configuration?.image = Self.countImage(tabs.count)
        allTabs.accessibilityLabel = tabs.count == 1 ? "All tabs, 1 tab" : "All tabs, \(tabs.count) tabs"
    }

    private func updateProgress() {
        let p = Float(webView.estimatedProgress)
        progress.isHidden = !webView.isLoading && p >= 1
        progress.setProgress(p, animated: p > progress.progress)
        if p >= 1 {
            UIView.animate(withDuration: 0.3, delay: 0.2) { self.progress.alpha = 0 } completion: { _ in
                self.progress.isHidden = true
                self.progress.alpha = 1
                self.progress.progress = 0
            }
        }
    }

    /// At rest the pill shows the site, not the whole address ("nytimes.com").
    static func shortAddress(_ url: URL?) -> String {
        guard let url, let host = url.host else { return "" }
        if host.hasSuffix("duckduckgo.com"), let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "q" })?.value {
            return q
        }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    // The pill is at the top, so the keyboard comes up well clear of it; while typing, Cancel takes the ••• place.
    func textFieldDidBeginEditing(_ textField: UITextField) {
        field.textAlignment = .natural
        setFieldInsets(editing: true)
        field.text = webView.url?.absoluteString ?? ""
        cancel.isHidden = false
        more.isHidden = true
        moreDot.alpha = 0
        DispatchQueue.main.async { textField.selectAll(nil) }
    }

    func textFieldDidEndEditing(_ textField: UITextField) {
        field.textAlignment = .center
        setFieldInsets(editing: false)
        cancel.isHidden = true
        more.isHidden = false
        moreDot.alpha = 1
        updateBar()
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        if let url = Search.destination(for: textField.text ?? "") { go(to: url) }
        textField.resignFirstResponder()
        return false
    }

    @objc private func cancelEditing() { field.resignFirstResponder() }

    // MARK: - Actions

    @objc private func goBack() {
        if !blocked.isHidden { return leaveBlocked() }
        webView.goBack()
    }

    @objc private func pulled() {
        current?.recoveredAddresses.removeAll()
        loadReason = "pull"
        webView.reload()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in self?.webView.scrollView.refreshControl?.endRefreshing() }
    }

    @objc private func sharePage() {
        guard let shown = webView.url else { return }
        // The YouTube app shares a video as its short youtu.be address (YouTubeApp.shareAddress).
        let url = Flavor.isYouTube ? YouTubeApp.shareAddress(shown) : shown
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = shareInField
        present(sheet, animated: true)
    }

    // MARK: - Blocked pages

    /// The calm page, kept on its tab: shown now if that tab is open, else when it is opened.
    private func showBlocked(_ info: BlockedInfo, in web: WKWebView) {
        guard let tab = tab(for: web) else { return }
        tab.blocked = info
        guard tab === current else { return }
        blocked.show(title: info.title, reason: info.reason, address: info.address, calm: info.calm, retry: info.calm)
        updateProgress()
        updateBar()
    }

    private func showBlocked(_ title: String, _ reason: String, _ url: URL?, in web: WKWebView) {
        showBlocked(BlockedInfo(title: title, reason: reason, address: url?.host ?? url?.absoluteString ?? "", calm: false), in: web)
    }

    private func leaveBlocked() {
        current.blocked = nil
        blocked.isHidden = true
        // The YouTube app: a search YouTube's page made by changing its own address is not a load that can be
        // stopped, so its results are still under the stopped page. Leaving it goes to YouTube's home, not to them.
        if Flavor.isYouTube, let web = webView, let url = web.url, HistoryRecorder.stoppedOnArrival(url) {
            web.load(URLRequest(url: Flavor.home))
        }
        updateBar()
    }

    // MARK: - Every navigation passes through Policy

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let isMainFrame = navigationAction.targetFrame?.isMainFrame ?? true
        // SafeSearch is written into every search engine's address, Back and Forward included (SafeSearch.swift); a
        // frame inside a page that searches without it does not load.
        // YouTube's Restricted Mode, set before every YouTube page (its cookie; a page that turned it off gets it back).
        // Not in the YouTube app: no Restricted Mode there (YouTube.swift).
        if !Flavor.isYouTube, let url = navigationAction.request.url, SafeSearch.isYouTube(url) { SafeSearch.restrictYouTube(webView.configuration.websiteDataStore) }
        if let url = navigationAction.request.url, let safe = SafeSearch.enforce(url) {
            decisionHandler(.cancel)
            if isMainFrame { webView.load(URLRequest(url: safe)) }
            return
        }
        // In the Browser, Instagram's and Facebook's own pages open in their own apps (SiteHandoff.swift).
        if handOver(navigationAction, in: webView) { return decisionHandler(.cancel) }
        // Instagram's home feed is always the Following feed (Flavor.followingFeed), in both apps; Back and Forward
        // keep what they had.
        if isMainFrame, navigationAction.navigationType != .backForward, let url = navigationAction.request.url,
           let following = Flavor.rewrite(url) {
            decisionHandler(.cancel)
            if webView === self.webView, loadReason == nil { loadReason = "following" }
            webView.load(URLRequest(url: following))
            return
        }
        if isMainFrame, webView === self.webView {
            switch navigationAction.navigationType {
            case .backForward:
                loadKind = "back"
                // Back or Forward inside Instagram's one page loads nothing, so it is noted here, as "nav:back".
                if Flavor.isSiteApp, !Self.underTest { FilterStats.shared.count("nav-back"); Feed.shared.beat("nav:back") }
            case .reload: loadKind = "reload"
            case .linkActivated: loadKind = "link"
            case .formSubmitted, .formResubmitted: loadKind = "form"
            default: loadKind = "page"
            }
        }
        switch Policy.decide(request: navigationAction.request, isMainFrame: isMainFrame) {
        case .allow:
            // A link with no frame of its own that did not get a new tab (below) opens in a new tab here.
            // In the Instagram app it opens in its one page.
            if navigationAction.targetFrame == nil {
                decisionHandler(.cancel)
                if !Flavor.isSiteApp { newTab() }
                self.webView.load(navigationAction.request)
                return
            }
            if isMainFrame, let tab = tab(for: webView) {
                tab.blocked = nil
                if tab === current { blocked.isHidden = true }
            }
            // Allow without handing the link to another app (a universal link would open that app); WebKit's
            // _WKNavigationActionPolicyAllowWithoutTryingAppLink, which browsers built on WKWebView use.
            decisionHandler(WKNavigationActionPolicy(rawValue: WKNavigationActionPolicy.allow.rawValue + 2) ?? .allow)
        case .openOutside:
            decisionHandler(.cancel)
            if let url = navigationAction.request.url { UIApplication.shared.open(url) }
        case .ignore:
            decisionHandler(.cancel)
        case let .block(title, reason):
            decisionHandler(.cancel)
            if isMainFrame || navigationAction.targetFrame == nil {
                HistoryRecorder.shared.failed(webView, url: navigationAction.request.url, blocked: true)
                showBlocked(title, reason, navigationAction.request.url, in: webView)
            }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        switch Policy.decide(response: navigationResponse.response, isMainFrame: navigationResponse.isForMainFrame, canShow: navigationResponse.canShowMIMEType) {
        case .allow, .openOutside, .ignore:
            decisionHandler(.allow)
        case let .block(title, reason):
            decisionHandler(.cancel)
            if navigationResponse.isForMainFrame {
                HistoryRecorder.shared.failed(webView, url: navigationResponse.response.url, blocked: true)
                showBlocked(title, reason, navigationResponse.response.url, in: webView)
            }
        }
    }

    // Links and scripts that open a new window open in a new tab. WebKit loads the request into the web view returned
    // here, through the same delegates, so Policy sees it as it sees every navigation.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // The Instagram app keeps one page: a new window's link loads there, through Policy as always.
        if Flavor.isSiteApp {
            webView.load(navigationAction.request)
            return nil
        }
        let made = makeWebView(configuration)
        let opener = self.tab(for: webView)
        newTab(webView: made).opener = opener
        return made
    }

    // A page closing a window it opened (window.close()) closes that tab.
    func webViewDidClose(_ webView: WKWebView) {
        if let tab = tab(for: webView) { close(tab) }
    }

    /// A whole page has started to show: its reason goes to the mini PC (noteLoad).
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        guard webView === self.webView else { return }
        noteLoad()
        setEdgeSwipe(webView)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        HistoryRecorder.shared.finished(webView)
        restorePlace(in: webView)
        if Flavor.isSiteApp {
            matchStrips()
            let id = Accounts.current.id
            // Instagram's page says who is signed in; an account is named after them (Accounts.swift).
            if Flavor.isInstagram { webView.evaluateJavaScript(Accounts.usernameScript) { name, _ in Accounts.learnName(name as? String ?? "", for: id) } }
        }
        webView.scrollView.refreshControl?.endRefreshing()
        updateBar()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        webView.scrollView.refreshControl?.endRefreshing()
        let e = error as NSError
        if e.code == NSURLErrorCancelled || e.code == 102 /* frame load interrupted, a cancelled navigation */ { return updateBar() }
        let url = (e.userInfo[NSURLErrorFailingURLErrorKey] as? URL)
        // A name that does not resolve, or a host that refuses, while the phone is online: a DNS block (TechLockdown).
        // Gateway's block answer serves Cloudflare's block page under its own certificate, so an untrusted certificate
        // counts too (2026-12-17, the adversarial pass: "every probe is caught, listed and kept").
        let dnsBlock = [NSURLErrorCannotFindHost, NSURLErrorDNSLookupFailed, NSURLErrorCannotConnectToHost,
                        NSURLErrorServerCertificateUntrusted, NSURLErrorServerCertificateHasUnknownRoot,
                        NSURLErrorServerCertificateHasBadDate, NSURLErrorSecureConnectionFailed].contains(e.code)
            && network.currentPath.status == .satisfied
        HistoryRecorder.shared.failed(webView, url: url, blocked: dnsBlock)
        showBlocked(BlockedInfo(title: "This page did not open", reason: e.localizedDescription, address: url?.host ?? "", calm: true, retry: url), in: webView)
        updateBar()
    }

    /// Reopen the same permitted address after a process loss; repeated losses offer a retry at that address.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard let tab = tab(for: webView) else { return }
        FilterStats.shared.count("page-restarted")
        if webView === self.webView { rememberPlace(); loadReason = "crash" }
        let address = Self.recoveryAddress(webView.url ?? tab.url)
        if !tab.recoveredAddresses.insert(address).inserted, Flavor.isSiteApp {
            pauseRecovery(at: address, in: webView)
        } else {
            tab.stays = SiteHandoff.site(of: address) // the same page again, where it was
            tab.url = address; prepareRestore(tab, in: webView)
            webView.load(URLRequest(url: address))
        }
    }

    // Alerts, confirms and prompts from pages, as plain sheets.
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: frame.securityOrigin.host, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(alert.textFields?.first?.text) })
        present(alert, animated: true)
    }
}

// The page shown instead of one the browser does not open: what happened, in a line, and the way back.
final class BlockedView: UIView {
    var onBack: (() -> Void)?
    /// For a page that did not open (no connection): the button tries it again.
    var onRetry: (() -> Void)?
    private var retries = false
    private let button = UIButton(type: .system)
    private let icon = UIImageView()
    private let title = UILabel()
    private let reason = UILabel()
    private let address = UILabel()

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = Look.bg

        icon.tintColor = Look.muted
        icon.contentMode = .scaleAspectFit
        icon.heightAnchor.constraint(equalToConstant: 32).isActive = true

        title.font = .systemFont(ofSize: 17, weight: .semibold)
        title.textColor = Look.text
        title.textAlignment = .center
        title.numberOfLines = 0

        reason.font = .systemFont(ofSize: 15)
        reason.textColor = Look.muted
        reason.textAlignment = .center
        reason.numberOfLines = 0

        address.font = .systemFont(ofSize: 13)
        address.textColor = Look.faint
        address.textAlignment = .center

        button.setTitle("Go back", for: .normal)
        button.titleLabel?.font = .systemFont(ofSize: 16, weight: .medium)
        button.tintColor = Look.text
        button.backgroundColor = Look.raised
        button.layer.cornerRadius = 12
        button.layer.cornerCurve = .continuous
        button.heightAnchor.constraint(equalToConstant: 44).isActive = true
        button.widthAnchor.constraint(greaterThanOrEqualToConstant: 140).isActive = true
        button.addTarget(self, action: #selector(goBack), for: .touchUpInside)

        let stack = UIStackView(arrangedSubviews: [icon, title, reason, address, button])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 8
        stack.setCustomSpacing(16, after: icon)
        stack.setCustomSpacing(24, after: address)
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 32),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -32),
        ])
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    func show(title: String, reason: String, address: String, calm: Bool = false, retry: Bool = false) {
        retries = retry
        button.setTitle(retry ? "Try again" : "Go back", for: .normal)
        let symbol = calm ? "wifi.exclamationmark" : "hand.raised"
        icon.image = UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 28, weight: .light))
        self.title.text = title
        self.reason.text = reason
        self.address.text = address
        self.address.isHidden = address.isEmpty
        isHidden = false
        plain(title == SearchBlock.termTitle)
        #if YOUTUBE_APP
        // A stopped search is "No results" under YouTube's own bar (ios/YouTube/NoResults.swift).
        NoResults.shared.stopped(self, search: title == SearchBlock.termTitle)
        #endif
    }

    /// A stopped search: "No results" and nothing else but the way back, a quiet arrow (in YouTube's app its own bar).
    private func plain(_ on: Bool) {
        if on { title.text = "No results" }
        title.font = on ? .systemFont(ofSize: 16) : .systemFont(ofSize: 17, weight: .semibold)
        title.textColor = on ? Look.muted : Look.text
        icon.isHidden = on
        reason.isHidden = on
        address.isHidden = on || (address.text ?? "").isEmpty
        button.isHidden = on
        #if YOUTUBE_APP
        alpha = 1
        isUserInteractionEnabled = true
        #else
        arrow.isHidden = !on
        #endif
    }

    #if YOUTUBE_APP
    override var isHidden: Bool { didSet { if isHidden { NoResults.shared.over() } } }
    #else
    private lazy var arrow: UIButton = {
        let b = UIButton(type: .system)
        b.setImage(UIImage(systemName: "chevron.left", withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .regular)), for: .normal)
        b.tintColor = Look.muted
        b.accessibilityLabel = "Back"
        b.addTarget(self, action: #selector(goBack), for: .touchUpInside)
        b.translatesAutoresizingMaskIntoConstraints = false
        addSubview(b)
        NSLayoutConstraint.activate([
            b.topAnchor.constraint(equalTo: safeAreaLayoutGuide.topAnchor, constant: 4),
            b.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 4),
            b.widthAnchor.constraint(equalToConstant: 44), b.heightAnchor.constraint(equalToConstant: 44),
        ])
        return b
    }()
    #endif

    @objc private func goBack() { if retries { onRetry?() } else { onBack?() } }
}

#if INSTAGRAM_APP
// The Following feed, loaded fresh after time away. Here at the end, and only in the Instagram app: nothing above moves
// to another line, so the other apps' builds stay exactly as they were and offer no update.
extension BrowserViewController {
    static let feedFreshAfter: TimeInterval = 10 * 60
    static func isFeedOld(leftAt: Double, now: Date = Date()) -> Bool { leftAt <= 0 || now.timeIntervalSince1970 - leftAt >= feedFreshAfter }

    /// A page's request. The feed is always asked of the server, never answered from a copy kept on the phone; its
    /// scripts and pictures may still come from the phone.
    static func request(for url: URL) -> URLRequest {
        Flavor.isHome(url) ? URLRequest(url: url, cachePolicy: .reloadRevalidatingCacheData) : URLRequest(url: url)
    }

    /// How a fresh feed is loaded; the app tests answer with their own page here.
    static var startLoad: (WKWebView, URLRequest) -> Void = { web, request in web.load(request) }

    /// The Following feed itself, the app's home; not Favorites or another feed.
    static func isFollowingFeed(_ url: URL) -> Bool {
        guard Flavor.isHome(url) else { return false }
        let variant = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "variant" }?.value
        return variant == nil || variant == "home" || variant == "following"
    }

    /// Back on the Following feed after `feedFreshAfter`: loaded new from the server, at its top. A thread, a post, a
    /// profile, a story or a composer has its own address and is left as it is, and so is anything open or half written
    /// on the feed itself (ig-app.js, holdsWork).
    private func backOnFeed() {
        let left = UserDefaults.standard.double(forKey: Self.leftAtKey)
        UserDefaults.standard.removeObject(forKey: Self.leftAtKey) // once for each time away
        guard left > 0, Self.isFeedOld(leftAt: left), presentedViewController == nil, current?.blocked == nil,
              let web = webView, let url = web.url, Self.isFollowingFeed(url) else { return }
        // Asked by an event, not in the filter's own world: that form of the call links a library that older iPhone
        // systems do not have, and the app then cannot open at all.
        let ask = "document.dispatchEvent(new Event('igapp-work')); document.documentElement.getAttribute('data-igapp-work') !== 'none'"
        web.evaluateJavaScript(ask) { [weak self, weak web] value, error in
            guard let self, let web, web === self.webView, web.url == url, self.presentedViewController == nil,
                  self.current?.blocked == nil else { return }
            // An error here means the page itself is gone (its process ended): nothing to keep.
            if error == nil, value as? Bool != false { return }
            FilterStats.shared.count("page-fresh")
            self.loadReason = "fresh"
            self.pendingRestore = nil
            self.restoringScroll = nil
            self.restoreID = nil
            self.current?.scrollPosition = nil
            web.evaluateJavaScript("scrollTo(0, 0)", completionHandler: nil)
            Self.startLoad(web, Self.request(for: Flavor.home))
        }
    }
}
#endif
