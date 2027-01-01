import AVFoundation
import MediaPlayer
import UIKit
import WebKit

// Only in the YouTube app. The sleep timer: 15, 30 or 45 minutes, 1, 2 or 3 hours, or the end of the video. At the end
// the sound fades over a few seconds and the video stops, in the page, in the small window, in sound only and with the
// phone locked; nothing starts it again but a tap or the lock screen's play (yt-sleep.js, and yt-leave.js asks it first).
//
// The end is a time of day. The page compares it with the clock as the video plays, the app with a timer of its own and
// whenever it comes to the front: whichever is first. An end that went by with nothing playing is simply over.
//
// The fade is the phone's media volume, put back once the video has stopped: WebKit takes no volume from a page or an app
// on an iPhone (HTMLMediaElement, defaultVolumeLocked).
@MainActor
final class SleepTimer {
    static let shared = SleepTimer()
    static let handler = "yts"
    static let minutes = [15, 30, 45, 60, 120, 180]
    static let changed = Notification.Name("SleepTimer.changed")

    enum Choice: Equatable { case off, minutes(Int), endOfVideo }
    private(set) var choice = Choice.off
    private(set) var end: Date?
    /// Stopped by the timer, and not played by hand since.
    private(set) var asleep = false
    private(set) var ending = false
    private var timer: Timer?
    private var task: UIBackgroundTaskIdentifier = .invalid
    #if DEBUG
    private var testSet = false
    #endif
    var clock: () -> Date = Date.init
    var volume: MediaVolume = PhoneVolume()
    static var fade: TimeInterval = 5

    init() {
        for name in [UIApplication.didBecomeActiveNotification, UIApplication.willEnterForegroundNotification] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { guard let self else { return }; if !self.ending { self.volume.putBack() }; self.look() }
            }
        }
    }

    static func attach(to ucc: WKUserContentController) {
        if let script, !ucc.userScripts.contains(where: { $0.source == script.source }) { ucc.addUserScript(script) }
        ucc.removeScriptMessageHandler(forName: handler, contentWorld: InstagramFilter.world)
        ucc.addScriptMessageHandler(Receiver(), contentWorld: InstagramFilter.world, name: handler)
    }

    static let script: WKUserScript? = {
        guard let url = Bundle.main.url(forResource: "yt-sleep", withExtension: "js"), let source = try? String(contentsOf: url, encoding: .utf8) else {
            assertionFailure("missing yt-sleep")
            return nil
        }
        return WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: InstagramFilter.world)
    }()

    // MARK: - Set, changed, stopped

    func set(_ new: Choice) {
        if ending { volume.putBack(); endTask() } // changed while the sound was already going down
        choice = new
        end = nil
        ending = false
        if case .minutes(let m) = new { end = clock().addingTimeInterval(Double(m) * 60) }
        if new != .off { asleep = false }
        schedule()
        tellPage()
        NotificationCenter.default.post(name: Self.changed, object: nil)
        if new != .off { Feed.shared.beat("sleep:set", data: "{\"minutes\":\(end == nil ? 0 : Self.minutesOf(new))}") }
    }

    private static func minutesOf(_ c: Choice) -> Int { if case .minutes(let m) = c { return m }; return 0 }

    /// For the page: {end, video, asleep}.
    var state: [String: Any] {
        var s: [String: Any] = ["video": choice == .endOfVideo, "asleep": asleep]
        if let end { s["end"] = end.timeIntervalSince1970 * 1000 }
        return s
    }

    private func tellPage() {
        guard let data = try? JSONSerialization.data(withJSONObject: state), let json = String(data: data, encoding: .utf8) else { return }
        run("__ytSleep.set(\(json))")
    }

    private func schedule() {
        timer?.invalidate()
        timer = nil
        guard let end else { return }
        let t = Timer(timeInterval: max(0.1, end.timeIntervalSince(clock())), repeats: false) { _ in MainActor.assumeIsolated { SleepTimer.shared.look() } }
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    /// Is it time? By the clock: a timer that came early waits on, one that came late is late.
    func look() {
        guard let end, !ending else { return }
        guard clock() >= end else { return schedule() }
        run("__ytSleep.plays()") { [weak self] playing in
            MainActor.assumeIsolated { if playing as? Bool == true { self?.finish() } else { self?.clear() } }
        }
    }

    private func clear() {
        guard !ending, choice != .off else { return }
        set(.off)
    }

    // MARK: - The end

    private func finish() {
        guard !ending, choice != .off else { return }
        ending = true
        let late = end.map { clock().timeIntervalSince($0) } ?? 0
        endTask()
        task = UIApplication.shared.beginBackgroundTask(withName: "sleep-timer") { MainActor.assumeIsolated { SleepTimer.shared.endTask() } }
        volume.fade(over: Self.fade) { [weak self] faded in
            MainActor.assumeIsolated {
                guard let self, self.ending else { return }
                self.run("__ytSleep.stop()") { _ in
                    MainActor.assumeIsolated {
                        self.stopped()
                        Feed.shared.beat("sleep:end", data: "{\"late\":\(Int(late * 1000)),\"faded\":\(faded ? 1 : 0)}")
                        // The last of the sound is out before the volume is what it was.
                        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { MainActor.assumeIsolated { self.volume.putBack(); self.endTask() } }
                    }
                }
            }
        }
    }

    private func endTask() {
        guard task != .invalid else { return }
        UIApplication.shared.endBackgroundTask(task)
        task = .invalid
    }

    private func stopped() {
        choice = .off; end = nil; asleep = true; ending = false
        timer?.invalidate(); timer = nil
        NotificationCenter.default.post(name: Self.changed, object: nil)
    }

    /// The page's answer to `__ytSleep.<call>` (the tests answer for it).
    var page: ((String, ((Any?) -> Void)?) -> Void)?
    private func run(_ js: String, _ done: ((Any?) -> Void)? = nil) {
        if let page { return page(js, done) }
        guard let web = Leaving.web else { done?(nil); return }
        web.__evaluateJavaScript("globalThis.__ytSleep ? (__ytSleep.ours(), \(js)) : null", inFrame: nil, in: InstagramFilter.world) { value, _ in done?(value) }
    }

    func heard(_ what: String, from web: WKWebView?) -> Any? {
        switch what {
        case "state":
            #if DEBUG
            // The UI tests: a timer of so many seconds, from the page's first load.
            let args = ProcessInfo.processInfo.arguments
            if !testSet, let i = args.firstIndex(of: "-ytSleepIn"), i + 1 < args.count, let s = Double(args[i + 1]) {
                testSet = true; choice = .minutes(180); end = clock().addingTimeInterval(s); schedule()
            }
            #endif
            return state
        case "open": show(from: web)
        case "due": finish()
        case "stopped": if !ending { stopped(); volume.putBack() } // (the page by itself)
        case "awake": asleep = false
        case "over": clear()
        case "answered": Feed.shared.beat("sleep:answered")
        default: return nil
        }
        return true
    }

    private final class Receiver: NSObject, WKScriptMessageHandlerWithReply {
        func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
            MainActor.assumeIsolated {
                guard message.frameInfo.isMainFrame, let what = (message.body as? [String: Any])?["sleep"] as? String else { return replyHandler(nil, "bad") }
                replyHandler(SleepTimer.shared.heard(what, from: message.webView), nil)
            }
        }
    }

    // MARK: - On the screen

    /// "29 min", "2 h 5 min"; nil when none runs by the clock.
    var left: String? {
        guard let end else { return nil }
        let m = max(1, Int((end.timeIntervalSince(clock()) / 60).rounded(.up)))
        return m < 60 ? "\(m) min" : m % 60 == 0 ? "\(m / 60) h" : "\(m / 60) h \(m % 60) min"
    }
    /// The menu's line.
    var summary: String { choice == .endOfVideo ? "End of this video" : left.map { "\($0) left" } ?? "Off" }

    private func show(from web: WKWebView?) {
        var top = web?.window?.rootViewController
        while let next = top?.presentedViewController { top = next }
        guard let top, !(top is UINavigationController) else { return }
        let list = SleepTimerViewController()
        list.navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { [weak list] _ in list?.dismiss(animated: true) })
        let nav = UINavigationController(rootViewController: list)
        nav.navigationBar.tintColor = SiteLook.accent
        if let sheet = nav.sheetPresentationController { sheet.detents = [.medium(), .large()]; sheet.prefersGrabberVisible = true }
        top.present(nav, animated: true)
    }
}

// MARK: - The volume

@MainActor
protocol MediaVolume: AnyObject {
    /// Down to nothing; then whether it moved.
    func fade(over seconds: TimeInterval, done: @escaping (Bool) -> Void)
    /// As it was before the fade, if there was one.
    func putBack()
}

/// The phone's media volume, by the system's own slider. What it was is kept until it is back, also if the app ends.
@MainActor
final class PhoneVolume: MediaVolume {
    private static let key = "sleep.volume"
    private let view = MPVolumeView(frame: CGRect(x: -300, y: -300, width: 100, height: 30))
    private var slider: UISlider? { view.subviews.compactMap { $0 as? UISlider }.first }
    private var timer: Timer?

    /// In the window, off its edge: the system then shows no volume of its own on the screen.
    private func ready() {
        let own = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.delegate is SceneDelegate }
        guard view.window == nil, let window = own?.windows.first else { return }
        view.isUserInteractionEnabled = false
        view.accessibilityElementsHidden = true
        window.insertSubview(view, at: 0)
        view.layoutIfNeeded()
    }

    func fade(over seconds: TimeInterval, done: @escaping (Bool) -> Void) {
        ready()
        let from = AVAudioSession.sharedInstance().outputVolume, start = Date()
        if from > 0, UserDefaults.standard.object(forKey: Self.key) == nil { UserDefaults.standard.set(from, forKey: Self.key) }
        timer?.invalidate()
        let t = Timer(timeInterval: 0.2, repeats: true) { [weak self] t in
            MainActor.assumeIsolated {
                let part = Float(min(1, Date().timeIntervalSince(start) / seconds))
                self?.slider?.setValue(from * (1 - part), animated: false)
                self?.slider?.sendActions(for: .touchUpInside)
                guard part >= 1 else { return }
                t.invalidate()
                done(from > 0 && AVAudioSession.sharedInstance().outputVolume < from)
            }
        }
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    func putBack() {
        guard let was = UserDefaults.standard.object(forKey: Self.key) as? Float else { return }
        timer?.invalidate()
        ready()
        guard let slider else { UserDefaults.standard.removeObject(forKey: Self.key); return }
        slider.setValue(was, animated: false)
        slider.sendActions(for: .touchUpInside)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
            // Kept for the next time the app is in front should the phone not have taken it.
            if abs(AVAudioSession.sharedInstance().outputVolume - was) < 0.07 { UserDefaults.standard.removeObject(forKey: Self.key) }
        }
    }
}

// MARK: - The list

/// The choices, the one that runs marked, with the time left. In the player's moon and in the app's menu.
final class SleepTimerViewController: UITableViewController {
    private let rows: [(String, SleepTimer.Choice)] = [
        ("Off", .off), ("15 minutes", .minutes(15)), ("30 minutes", .minutes(30)), ("45 minutes", .minutes(45)),
        ("1 hour", .minutes(60)), ("2 hours", .minutes(120)), ("3 hours", .minutes(180)), ("End of this video", .endOfVideo),
    ]
    private var timer: Timer?

    init() { super.init(style: .insetGrouped) }
    required init?(coder: NSCoder) { nil }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Sleep timer"
        tableView.backgroundColor = SiteLook.bg
        tableView.separatorColor = SiteLook.line
        tableView.rowHeight = 46
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "row")
        NotificationCenter.default.addObserver(self, selector: #selector(again), name: SleepTimer.changed, object: nil)
    }
    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.again() } }
    }
    override func viewDidDisappear(_ animated: Bool) { super.viewDidDisappear(animated); timer?.invalidate() }
    @objc private func again() { tableView.reloadData() }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { rows.count }
    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "row", for: indexPath), (name, choice) = rows[indexPath.row]
        let timer = SleepTimer.shared, on = timer.choice == choice
        var c = UIListContentConfiguration.valueCell()
        c.text = name
        c.textProperties.color = SiteLook.text
        c.secondaryText = on ? timer.left.map { "\($0) left" } : nil
        c.secondaryTextProperties.color = SiteLook.muted
        cell.contentConfiguration = c
        cell.backgroundColor = SiteLook.raised
        cell.tintColor = SiteLook.accent
        cell.accessoryType = on ? .checkmark : .none
        cell.accessibilityTraits = on ? [.button, .selected] : .button
        return cell
    }
    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        SleepTimer.shared.set(rows[indexPath.row].1)
        dismiss(animated: true)
    }
}
