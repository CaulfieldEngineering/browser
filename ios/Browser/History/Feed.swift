import Foundation
import Network
import Security
import UIKit

// The feed to the mini PC. Every visit, and a heartbeat while the browser is in use, goes into a queue kept in a file
// on the phone and is sent in batches to the HQ service on the mini PC (hq-widget server/browser-feed.js) over the
// tailnet. Offline, the queue waits and is sent when the mini PC can be reached; sending never blocks browsing. Each
// event has a sequence number kept in the Keychain with this install's id, so the mini PC can tell a gap (a lost queue)
// from a quiet phone. The key for the feed is asked for and kept by itself (it is good for nothing but the feed). There
// is no switch.

struct FeedEvent: Codable, Equatable {
    let seq: Int
    let type: String // "visit" or "beat"
    let at: Date
    var url: String?
    var title: String?
    var failed: Bool?
    var state: String? // a beat's: "active" (in use) or "background" (just left)
    var data: String? // a "report" (a picture hidden by hand): its record as JSON, never the picture or an address
    var recovered: Bool? // a visit sent again from History for a window the mini PC lost (2026-12-14)
    var blocked: Bool? // a visit that was stopped (the rules, the filter, a DNS block): a row in the recent searches
}

/// Small values that should outlive a reinstall: the install id, the last sequence number, the feed key.
protocol SecretStore: AnyObject {
    func string(_ key: String) -> String?
    func set(_ value: String?, for key: String)
}

final class MemorySecrets: SecretStore {
    var values: [String: String] = [:]
    func string(_ key: String) -> String? { values[key] }
    func set(_ value: String?, for key: String) { values[key] = value }
}

/// The Keychain, this device only. If the Keychain refuses (as an unsigned simulator build can), UserDefaults.
final class KeychainSecrets: SecretStore {
    private let service = "com.caulfieldengineering.browser.feed"

    func string(_ key: String) -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                    kSecAttrAccount as String: key, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: AnyObject?
        if SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data, let s = String(data: data, encoding: .utf8) {
            return s
        }
        return UserDefaults.standard.string(forKey: "feed." + key)
    }

    /// A value is changed in place, never deleted and added again: the app ended between the two once and the sequence
    /// number was gone, so the next event started again at 1 under the same install (2026-12-14).
    func set(_ value: String?, for key: String) {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: key]
        guard let value else {
            SecItemDelete(base as CFDictionary)
            UserDefaults.standard.removeObject(forKey: "feed." + key)
            return
        }
        let data = Data(value.utf8)
        var status = SecItemUpdate(base as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var item = base
            item[kSecValueData as String] = data
            item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(item as CFDictionary, nil)
        }
        if status == errSecSuccess {
            UserDefaults.standard.removeObject(forKey: "feed." + key)
        } else {
            // The Keychain still holds the old value and is read first: take it away so this one is read.
            SecItemDelete(base as CFDictionary)
            UserDefaults.standard.set(value, forKey: "feed." + key)
        }
    }
}

/// The waiting events, in a file, oldest first.
final class FeedQueue {
    /// Beyond this the oldest go (the mini PC sees the missing numbers as a gap).
    static let cap = 20000
    let file: URL
    private(set) var events: [FeedEvent] = []
    private let secrets: SecretStore
    private let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .iso8601
        return e
    }()

    init(file: URL, secrets: SecretStore) {
        self.file = file
        self.secrets = secrets
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        if let data = try? Data(contentsOf: file), let saved = try? decoder.decode([FeedEvent].self, from: data) { events = saved }
    }

    /// This install's id, made once and kept with the sequence number.
    var install: String {
        if let id = secrets.string("install") { return id }
        let id = UUID().uuidString
        secrets.set(id, for: "install")
        return id
    }

    /// The last number used. Never goes back: also kept in a file beside the queue and read from the queue itself, so a
    /// number lost from the Keychain does not start the count again under the same install (the mini PC took every
    /// such event as one it already had, and the queue was dropped; 2026-12-14).
    var lastSeq: Int {
        let kept = Int(secrets.string("seq") ?? "") ?? 0
        let noted = (try? String(contentsOf: seqFile, encoding: .utf8)).flatMap { Int($0.trimmingCharacters(in: .whitespacesAndNewlines)) } ?? 0
        return max(kept, noted, events.last?.seq ?? 0)
    }

    private var seqFile: URL { file.deletingLastPathComponent().appendingPathComponent("seq") }

    @discardableResult
    func add(type: String, at: Date, url: String? = nil, title: String? = nil, failed: Bool? = nil, state: String? = nil, data: String? = nil,
             recovered: Bool? = nil, blocked: Bool? = nil) -> FeedEvent {
        _ = install
        let seq = lastSeq + 1
        secrets.set(String(seq), for: "seq") // first, so a number is never used twice
        try? String(seq).write(to: seqFile, atomically: true, encoding: .utf8)
        let event = FeedEvent(seq: seq, type: type, at: at, url: url, title: title, failed: failed, state: state, data: data, recovered: recovered, blocked: blocked)
        events.append(event)
        if events.count > Self.cap { events.removeFirst(events.count - Self.cap) }
        save()
        return event
    }

    /// Everything up to and including `seq` reached the mini PC.
    func drop(upTo seq: Int) {
        let before = events.count
        events.removeAll { $0.seq <= seq }
        if events.count != before { save() }
    }

    private func save() {
        if let data = try? encoder.encode(events) { try? data.write(to: file, options: .atomic) }
    }
}

enum FeedAnswer: Equatable {
    /// `recover`: a window whose events the mini PC lost; the visits History holds for it are sent again.
    case ok(upTo: Int, recover: DateInterval? = nil)
    case unauthorized
    case failed
}

protocol FeedTransport {
    func pair(name: String, completion: @escaping (String?) -> Void)
    func send(_ body: Data, key: String, completion: @escaping (FeedAnswer) -> Void)
    /// The merged recent searches of every device (the mini PC's list), or nil when it cannot be reached.
    func searches(key: String, completion: @escaping (Data?) -> Void)
    /// Where the attempt count and the hour stand (AttemptLock.swift), or nil when the mini PC cannot be reached.
    func lock(key: String, completion: @escaping (Data?) -> Void)
}

extension FeedTransport {
    func searches(key: String, completion: @escaping (Data?) -> Void) { completion(nil) }
    func lock(key: String, completion: @escaping (Data?) -> Void) { completion(nil) }
}

/// The HQ service on the mini PC, by its Tailscale name over HTTPS (its own certificate), reached through the
/// service's CONNECT tunnel on the tailnet address, because the phone does not resolve Tailscale names. The way the
/// HQ app reaches it (hq-widget ios/HQ/WebViewController.swift, `Server`). The addresses are not in this public repo:
/// the build puts them in the app as feed-server.json from the Actions secret FEED_SERVER
/// ({"host", "port", "proxy", "proxyPort"}). Without it the feed keeps its queue and sends nothing.
final class ServerTransport: FeedTransport {
    private struct Server: Decodable { let host: String; let port: Int; let proxy: String; let proxyPort: Int }
    private static let server: Server? = {
        // Simulator tests exercise local transports only, even when CI supplies the release server configuration.
        guard !BrowserViewController.underTest else { return nil }
        guard let url = Bundle.main.url(forResource: "feed-server", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(Server.self, from: data)
    }()
    static var name: String { server?.host ?? "" }
    static let base: URL? = server.flatMap { URL(string: "https://\($0.host):\($0.port)") }

    private let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        if let server = ServerTransport.server, let port = NWEndpoint.Port(rawValue: UInt16(server.proxyPort)) {
            var proxy = ProxyConfiguration(httpCONNECTProxy: NWEndpoint.hostPort(host: NWEndpoint.Host(server.proxy), port: port))
            proxy.matchDomains = [server.host]
            c.proxyConfigurations = [proxy]
        }
        c.timeoutIntervalForRequest = 20
        c.timeoutIntervalForResource = 60
        c.waitsForConnectivity = false
        return URLSession(configuration: c)
    }()

    func pair(name: String, completion: @escaping (String?) -> Void) {
        guard let base = Self.base else { return completion(nil) }
        var request = URLRequest(url: base.appendingPathComponent("api/browser/pair"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["name": name])
        session.dataTask(with: request) { data, response, _ in
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data,
                  let info = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return completion(nil) }
            completion(info["key"] as? String)
        }.resume()
    }

    func lock(key: String, completion: @escaping (Data?) -> Void) {
        guard let base = Self.base else { return completion(nil) }
        var request = URLRequest(url: base.appendingPathComponent("api/browser/lock"))
        request.setValue(key, forHTTPHeaderField: "x-widget-key")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 8
        session.dataTask(with: request) { data, response, _ in
            completion((response as? HTTPURLResponse)?.statusCode == 200 ? data : nil)
        }.resume()
    }

    func searches(key: String, completion: @escaping (Data?) -> Void) {
        guard let base = Self.base else { return completion(nil) }
        var request = URLRequest(url: base.appendingPathComponent("api/browser/searches"))
        request.setValue(key, forHTTPHeaderField: "x-widget-key")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 8
        session.dataTask(with: request) { data, response, _ in
            completion((response as? HTTPURLResponse)?.statusCode == 200 ? data : nil)
        }.resume()
    }

    func send(_ body: Data, key: String, completion: @escaping (FeedAnswer) -> Void) {
        guard let base = Self.base else { return completion(.failed) }
        var request = URLRequest(url: base.appendingPathComponent("api/browser/feed"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue(key, forHTTPHeaderField: "x-widget-key")
        request.httpBody = body
        session.dataTask(with: request) { data, response, _ in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 401 { return completion(.unauthorized) }
            guard status == 200, let data, let info = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let upTo = info["upTo"] as? Int else { return completion(.failed) }
            var recover: DateInterval?
            if let r = info["recover"] as? [String: Any], let from = (r["from"] as? String).flatMap(Feed.parseDate),
               let to = (r["to"] as? String).flatMap(Feed.parseDate), from < to {
                recover = DateInterval(start: from, end: to)
            }
            completion(.ok(upTo: upTo, recover: recover))
        }.resume()
    }
}

/// The queue and its sender. Everything runs on its own serial queue; callers never wait on the network.
final class Feed {
    /// Posted on the main queue after a batch reached the mini PC.
    static let sent = Notification.Name("FeedSent")
    static let shared = Feed(
        queueFile: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!.appendingPathComponent("feed/outbox.json"),
        secrets: KeychainSecrets(),
        transport: ServerTransport(),
        history: { window in
            // The months the window touches (a day either side for the time zone), oldest visit first.
            let f = DateFormatter()
            f.locale = Locale(identifier: "en_US_POSIX")
            f.dateFormat = "yyyy-MM"
            let first = f.string(from: window.start.addingTimeInterval(-86400)), last = f.string(from: window.end.addingTimeInterval(86400))
            let months = HistoryStore.shared.months().filter { $0 >= first && $0 <= last }
            return months.flatMap { HistoryStore.shared.visits(in: $0) }
                .filter { $0.at > window.start && $0.at < window.end }
                .sorted { $0.at < $1.at }
        }
    )

    static func parseDate(_ s: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: s) ?? ISO8601DateFormatter().date(from: s)
    }

    /// Most visits sent again for one lost window.
    static let recoverCap = 5000

    static let batchSize = 200
    /// Waits after a failure, longest last, then the longest again until it goes through.
    static let backoff: [TimeInterval] = [5, 15, 60, 120, 300]

    let work: DispatchQueue
    let queue: FeedQueue
    private let secrets: SecretStore
    private let transport: FeedTransport
    private let now: () -> Date
    /// Runs a block on `work` after a delay; the tests run it by hand.
    private let after: (TimeInterval, @escaping () -> Void) -> Void
    private var sending = false
    private var failures = 0
    private var retryPlanned = false
    private var monitor: NWPathMonitor?
    /// The visits History holds in a window, oldest first (HistoryStore).
    private let history: (DateInterval) -> [Visit]

    init(queueFile: URL, secrets: SecretStore, transport: FeedTransport, now: @escaping () -> Date = Date.init,
         after: ((TimeInterval, @escaping () -> Void) -> Void)? = nil, history: @escaping (DateInterval) -> [Visit] = { _ in [] }) {
        self.history = history
        self.queue = FeedQueue(file: queueFile, secrets: secrets)
        self.secrets = secrets
        self.transport = transport
        self.now = now
        let work = DispatchQueue(label: "feed")
        self.work = work
        self.after = after ?? { delay, block in work.asyncAfter(deadline: .now() + delay, execute: block) }
    }

    private static var version: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "" }
    private static var build: Int { Int(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "") ?? 0 }

    /// At launch: send what waited, and again whenever the network comes back.
    func start() {
        work.async {
            let monitor = NWPathMonitor()
            monitor.pathUpdateHandler = { [weak self] path in
                if path.status == .satisfied { self?.work.async { self?.failures = 0; self?.send() } }
            }
            monitor.start(queue: self.work)
            self.monitor = monitor
            self.send()
        }
    }

    func record(_ visit: Visit) {
        work.async {
            self.queue.add(type: "visit", at: visit.at, url: visit.url, title: visit.title, failed: visit.failed ? true : nil,
                           blocked: visit.blocked == true ? true : nil)
            self.soon()
        }
    }

    /// A matched word typed and sent on a page (typed.js): the words, for the recent searches on the mini PC.
    func typed(_ text: String, at: Date, plain: Bool = false) {
        work.async {
            self.queue.add(type: "typed", at: at, state: plain ? "plain" : nil, data: String(text.prefix(300)))
            self.soon()
        }
    }

    /// A picture hidden by hand: its record (HiddenByHand), as data.
    func report(_ json: String) {
        work.async {
            self.queue.add(type: "report", at: self.now(), data: String(json.prefix(4000)))
            self.soon()
        }
    }

    /// A heartbeat. The one on leaving a filtered app also carries how the filter ran (`data`: FilterStats.timing,
    /// timing only), so the mini PC can see the grey boxes in numbers; an older mini PC ignores it.
    func beat(_ state: String, data: String? = nil) {
        work.async {
            self.queue.add(type: "beat", at: self.now(), state: state, data: data.map { String($0.prefix(2000)) })
            self.soon()
        }
    }

    /// What the filter did, for the filter log on the mini PC (devices README "The filter log"): one event as JSON
    /// (action, what, rule, reason, error, n, app, version), never a picture, a page's text or an address.
    func filter(_ json: String) {
        work.async {
            self.queue.add(type: "filter", at: self.now(), data: String(json.prefix(2000)))
            self.soon()
        }
    }

    /// Send now if nothing is on its way (the app came to the front, or a test).
    func flush() { work.async { self.send() } }

    /// The mini PC's merged recent searches (RecentSearches), with the feed's own key; nil without a key or a connection.
    /// Where the attempt count and the hour stand (AttemptLock.swift), through the HQ service with the feed's key.
    func fetchLock(_ done: @escaping (Data?) -> Void) {
        work.async {
            guard let key = self.secrets.string("key") else { return done(nil) }
            self.transport.lock(key: key, completion: done)
        }
    }

    /// Staying on a flagged page past the mini PC's seconds (attempt-lock.js): one attempt, the kind only, never the page.
    func attempt(_ kind: String, at: Date) {
        work.async {
            self.queue.add(type: "attempt", at: at, state: String(kind.prefix(12)))
            self.soon()
        }
    }

    func fetchSearches(_ done: @escaping (Data?) -> Void) {
        work.async {
            guard let key = self.secrets.string("key") else { return done(nil) }
            self.transport.searches(key: key, completion: done)
        }
    }

    /// A visit usually comes with others (a redirect, the next page): wait two seconds and send them together.
    private func soon() {
        guard !retryPlanned else { return }
        retryPlanned = true
        after(2) { [weak self] in
            self?.retryPlanned = false
            self?.send()
        }
    }

    private func retryLater() {
        let wait = Self.backoff[min(failures, Self.backoff.count - 1)]
        failures += 1
        guard !retryPlanned else { return }
        retryPlanned = true
        after(wait) { [weak self] in
            self?.retryPlanned = false
            self?.send()
        }
    }

    /// The mini PC lost a window of events (2026-12-14: the sequence number went back and every batch was answered as
    /// already held): the visits History holds for it go again, with new numbers, their own times and `recovered`. Once
    /// per window; the window's start goes with every batch after, so the mini PC stops asking.
    private func recover(_ window: DateInterval) {
        let mark = ISO8601DateFormatter().string(from: window.start)
        guard secrets.string("recovered") != mark else { return }
        for v in history(window).prefix(Self.recoverCap) {
            queue.add(type: "visit", at: v.at, url: v.url, title: v.title, failed: v.failed ? true : nil, recovered: true)
        }
        secrets.set(mark, for: "recovered")
        soon()
    }

    /// One batch at a time. On success the next batch goes at once; on failure it waits (backoff) and tries again.
    private func send() {
        guard !sending, !queue.events.isEmpty else { return }
        guard let key = secrets.string("key") else {
            sending = true
            transport.pair(name: "\(Flavor.name) (iPhone)") { [weak self] key in
                guard let self else { return }
                self.work.async {
                    self.sending = false
                    if let key {
                        self.secrets.set(key, for: "key")
                        self.send()
                    } else {
                        self.retryLater()
                    }
                }
            }
            return
        }
        let batch = Array(queue.events.prefix(Self.batchSize))
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        let events = (try? JSONSerialization.jsonObject(with: encoder.encode(batch))) ?? []
        var body: [String: Any] = ["install": queue.install, "app": Flavor.feedApp, "version": Self.version, "build": Self.build,
                                   "pending": queue.events.count, "events": events]
        if let oldest = queue.events.first?.at { body["oldestPending"] = ISO8601DateFormatter().string(from: oldest) }
        if let done = secrets.string("recovered") { body["recoveredFrom"] = done }
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return }
        sending = true
        transport.send(data, key: key) { [weak self] answer in
            guard let self else { return }
            self.work.async {
                self.sending = false
                switch answer {
                case let .ok(upTo, recover):
                    self.failures = 0
                    self.queue.drop(upTo: upTo)
                    if let recover { self.recover(recover) }
                    // What was sent may have moved the attempt count: it is asked again (AttemptLock.swift).
                    DispatchQueue.main.async { NotificationCenter.default.post(name: Feed.sent, object: nil) }
                    if !self.queue.events.isEmpty, batch.last.map({ $0.seq <= upTo }) ?? false { self.send() }
                case .unauthorized:
                    // The key was revoked or lost on the mini PC: ask for a new one.
                    self.secrets.set(nil, for: "key")
                    self.retryLater()
                case .failed:
                    self.retryLater()
                }
            }
        }
    }
}

/// Says the browser is in use, every five minutes while it is in front, and when it comes to the front or leaves,
/// even with no visits, so the mini PC can tell "not browsing" from "the feed stopped".
final class Heartbeat {
    static let shared = Heartbeat(feed: Feed.shared)
    static let interval: TimeInterval = 300

    private let feed: Feed
    private let now: () -> Date
    private var timer: Timer?
    private(set) var lastBeat: Date?

    init(feed: Feed, now: @escaping () -> Date = Date.init) {
        self.feed = feed
        self.now = now
    }

    /// Watches the app coming to the front and going away.
    func start() {
        let center = NotificationCenter.default
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in self?.cameToFront() }
        center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in self?.wentAway() }
        if UIApplication.shared.applicationState == .active { cameToFront() }
    }

    func cameToFront() {
        beat("active")
        feed.flush()
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in self?.tick() }
    }

    func wentAway() {
        timer?.invalidate()
        timer = nil
        beat("background", data: Self.timing?())
        // A little time to get the last events out before iOS suspends the app.
        var task = UIBackgroundTaskIdentifier.invalid
        let end = {
            guard task != .invalid else { return }
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
        task = UIApplication.shared.beginBackgroundTask { end() }
        feed.flush()
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { end() }
    }

    /// Checked every minute while in front; beats once the interval has passed.
    func tick() {
        guard let last = lastBeat, now().timeIntervalSince(last) < Self.interval - 1 else { return beat("active") }
    }

    /// How the filter ran today, as JSON (set by the app at launch; nil when nothing was judged).
    static var timing: (() -> String?)?

    private func beat(_ state: String, data: String? = nil) {
        lastBeat = now()
        feed.beat(state, data: data)
    }
}

#if YOUTUBE_APP
extension ServerTransport {
    /// A look at a playing video that was over the line (VideoLook.swift): to the mini PC only.
    func look(_ body: Data, key: String) {
        guard let base = Self.base else { return }
        var request = URLRequest(url: base.appendingPathComponent("api/browser/look"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue(key, forHTTPHeaderField: "x-widget-key")
        request.httpBody = body
        session.dataTask(with: request).resume()
    }
}

extension Feed {
    /// Sent once and never kept on the phone: a look that does not arrive is dropped.
    func look(_ what: [String: Any]) {
        guard let body = try? JSONSerialization.data(withJSONObject: what) else { return }
        work.async {
            guard let key = self.secrets.string("key") else { return }
            (self.transport as? ServerTransport)?.look(body, key: key)
        }
    }
}
#endif
