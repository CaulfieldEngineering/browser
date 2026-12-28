import UIKit
import WebKit

// Attempt lock: repeated attempts to reach flagged material switch the app to text only (YouTube: audio only) for a set
// time. The numbers are set on the server.
//
// The count and the hour are the mini PC's (devices src/attemptlock.mjs), one for the laptop and the phone, asked through
// the HQ service with the feed's key (Feed.fetchLock): every 15 seconds while the app is in front, when it comes to the
// front, and after each batch the feed sends. While the hour runs, every web view gets a content rule list that stops
// pictures (and media, except on YouTube, whose sound plays) and the page script (filter/shared/attempt-lock.js), which
// asks for the state every two seconds, hides what is left and shows the quiet line. The end of the hour is kept in
// the Keychain, never made earlier here, and judged by the mini PC's clock (a clock set forward on the phone ends
// nothing): an app restart, a reinstall or cleared data reads it again, and while the mini PC cannot be reached the hour
// this phone knows of stays. There is no switch and nothing in the app ends it.
final class AttemptLock {
    static let shared = AttemptLock(fetch: { Feed.shared.fetchLock($0) }, secrets: KeychainSecrets())

    struct State: Equatable {
        var until: Date?
        var locked = false
        var count = 0
        var limit = 3
        var warn = false
        var dwellSec = 20
        /// The mini PC's clock when it answered (its answer's "now").
        var at: Date?
    }

    private(set) var state = State()
    private let fetch: (@escaping (Data?) -> Void) -> Void
    private let secrets: SecretStore
    private let webs = NSHashTable<WKWebView>.weakObjects()
    private var timer: Timer?
    private var endTimer: Timer?
    private var asking = false
    private var lastAsked = Date.distantPast
    private var started = false
    /// The phone's own clock is never trusted to end the hour (it can be set forward). Time is the mini PC's: its clock
    /// at the last answer plus the time since by the phone's uptime, which a clock change does not move. After a restart
    /// of the phone (uptime went back) the time since is not known, and the hour stays until the mini PC answers.
    /// Tests replace both.
    var now: () -> Date = Date.init
    var uptime: () -> TimeInterval = { ProcessInfo.processInfo.systemUptime }
    private var sync: (server: Date, uptime: TimeInterval)?
    /// The uptime when the mini PC last answered, since this launch: the page's dot is only colored by a count really read.
    private var readAt: TimeInterval?

    init(fetch: @escaping (@escaping (Data?) -> Void) -> Void, secrets: SecretStore) {
        self.fetch = fetch
        self.secrets = secrets
        if let s = secrets.string("attemptLockUntil"), let d = Feed.parseDate(s) {
            state.until = d
            if let line = secrets.string("attemptLockSync"), let bar = line.firstIndex(of: "|"),
               let server = Feed.parseDate(String(line[..<bar])), let up = TimeInterval(line[line.index(after: bar)...]) {
                sync = (server, up)
            }
            state.locked = serverNow().map { d > $0 } ?? true
            if !state.locked { state.until = nil }
        }
    }

    /// The mini PC's time now, as well as this phone can know it; nil when it cannot (the phone restarted since).
    func serverNow() -> Date? {
        guard let sync else { return nil }
        let up = uptime()
        guard up >= sync.uptime else { return nil }
        return sync.server.addingTimeInterval(up - sync.uptime)
    }

    /// The mini PC's answer: {"locked", "until", "count", "limit", "warn", "dwellSec", "now"}.
    static func parse(_ data: Data) -> State? {
        guard let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any], j["locked"] is Bool else { return nil }
        var s = State()
        s.locked = j["locked"] as? Bool ?? false
        s.until = s.locked ? (j["until"] as? String).flatMap(Feed.parseDate) : nil
        s.count = max(0, (j["count"] as? NSNumber)?.intValue ?? 0)
        s.limit = max(1, (j["limit"] as? NSNumber)?.intValue ?? 3)
        s.warn = j["warn"] as? Bool ?? false
        s.dwellSec = max(5, (j["dwellSec"] as? NSNumber)?.intValue ?? 20)
        s.at = (j["now"] as? String).flatMap(Feed.parseDate)
        return s
    }

    /// Takes an answer (nil: the mini PC could not be reached, so what is known stays). The end is the later of what
    /// this phone knew and what the mini PC says, judged by the mini PC's clock.
    func take(_ answer: State?) {
        if let answer {
            sync = (answer.at ?? now(), uptime())
            readAt = uptime()
            secrets.set("\(ISO8601DateFormatter().string(from: sync!.server))|\(sync!.uptime)", for: "attemptLockSync")
        }
        let clock = serverNow()
        var next = answer ?? state
        let later = [state.until, answer?.until].compactMap { $0 }.max()
        // Without a clock (the phone restarted, no answer yet) a known hour stays.
        let locked = later.map { u in clock.map { u > $0 } ?? true } ?? false
        next.until = locked ? later : nil
        next.locked = locked
        next.at = clock
        if locked { next.count = 0; next.warn = false }
        let stored = next.until.map { ISO8601DateFormatter().string(from: $0) }
        if stored != secrets.string("attemptLockUntil") { secrets.set(stored, for: "attemptLockUntil") }
        let changed = next.until != state.until || next.locked != state.locked || next.count != state.count
            || next.limit != state.limit || next.warn != state.warn || next.dwellSec != state.dwellSec
        state = next
        if changed { applyAll() }
        endTimer?.invalidate()
        endTimer = nil
        if locked, let until = later {
            // By elapsed time, not by the date: a clock set forward does not fire it early.
            let left = clock.map { until.timeIntervalSince($0) } ?? 60
            let timer = Timer(timeInterval: max(1, left + 1), repeats: false) { [weak self] _ in self?.take(nil); self?.refresh(force: true) }
            RunLoop.main.add(timer, forMode: .common)
            endTimer = timer
        }
    }

    /// Asks the mini PC (at most every 3 seconds unless forced).
    func refresh(force: Bool = false) {
        guard !asking, force || now().timeIntervalSince(lastAsked) > 3 else { return }
        asking = true
        lastAsked = now()
        fetch { [weak self] data in
            DispatchQueue.main.async {
                guard let self else { return }
                self.asking = false
                self.take(data.flatMap(Self.parse))
            }
        }
    }

    /// At launch (AppDelegate): ask now, every 15 seconds while in front, on coming to the front, after each feed batch.
    func start() {
        guard !started else { return }
        started = true
        let nc = NotificationCenter.default
        nc.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in self?.refresh(force: true); self?.tick(true) }
        nc.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in self?.tick(false) }
        nc.addObserver(forName: Feed.sent, object: nil, queue: .main) { [weak self] _ in self?.refresh() }
        tick(true)
        refresh(force: true)
    }

    private func tick(_ on: Bool) {
        timer?.invalidate()
        timer = nil
        guard on else { return }
        let t = Timer(timeInterval: 15, repeats: true) { [weak self] _ in self?.refresh() }
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    /// What the page script is given (InstagramFilter.Bridge op "lock", and on every change).
    var json: [String: Any] {
        var j: [String: Any] = ["locked": state.locked, "count": state.count, "limit": state.limit, "warn": state.warn, "dwellSec": state.dwellSec,
                                "age": readAt.map { max(0, uptime() - $0) } ?? -1]
        if let until = state.until, state.locked { j["until"] = ISO8601DateFormatter().string(from: until) }
        return j
    }

    /// The simulator tests only: back to no hour. There is nothing like it outside the tests.
    func resetForTests() {
        guard BrowserViewController.underTest else { return }
        state = State()
        sync = nil
        readAt = nil
        secrets.set(nil, for: "attemptLockUntil")
        secrets.set(nil, for: "attemptLockSync")
        endTimer?.invalidate()
        applyAll()
    }

    // ---- the web views ----------------------------------------------------------------------------------------------

    /// Every web view the app makes (BrowserViewController.makeWebView).
    func attach(_ web: WKWebView) {
        webs.add(web)
        apply(to: web)
    }

    private func applyAll() { for web in webs.allObjects { apply(to: web) } }

    private func apply(to web: WKWebView) {
        let on = state.locked
        Self.prepare { [weak web] rule in
            guard let web, let rule else { return }
            let ucc = web.configuration.userContentController
            ucc.remove(rule)
            if on { ucc.add(rule) }
        }
        // The page script asks for the state itself every two seconds (op "lock"), so nothing is pushed into the page.
    }

    /// Pictures stopped on every page; media too, except on YouTube's own pages (audio only: the sound plays, the page
    /// script keeps the picture from being drawn).
    static let rules = """
    [{"trigger":{"url-filter":".*","resource-type":["image"]},"action":{"type":"block"}},
     {"trigger":{"url-filter":".*","resource-type":["media"],"unless-domain":["*youtube.com","*youtube-nocookie.com"]},"action":{"type":"block"}}]
    """
    private static var rule: WKContentRuleList?
    private static var waiting: [(WKContentRuleList?) -> Void] = []
    static func prepare(_ completion: @escaping (WKContentRuleList?) -> Void) {
        if let rule { completion(rule); return }
        waiting.append(completion)
        guard waiting.count == 1 else { return }
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "attempt-lock-v1", encodedContentRuleList: rules) { result, _ in
            DispatchQueue.main.async {
                rule = result
                let callbacks = waiting
                waiting.removeAll()
                callbacks.forEach { $0(result) }
            }
        }
    }
}
