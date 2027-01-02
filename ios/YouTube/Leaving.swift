import AVFoundation
import AVKit
import UIKit
import WebKit

// Only in the YouTube app. A video playing when the app is left: it goes on in iOS's small window, or, where iOS opens
// none, its sound goes on; and it is back in the page, at the same place, when the app is.
//
// What WebKit and iOS do (WebKit's source, ApplicationStateTracker and MediaSessionManagerInterface, and Apple's answers
// in its developer forum, threads 819235 and 849984):
//   - WebKit pauses every video with sound as the app reaches the background or the phone locks, unless its small window
//     is up. Playing it again afterwards leaves a gap, and under the lock it is refused. WebKit takes "the app is in the
//     background" from the scene of the window its view is in. So the view of a page that is playing moves to a window
//     of no scene in that moment (Shelter), WebKit has nothing to pause for, and it moves back when the app is in front.
//   - No app may have the small window opened by itself for a video in the page, and a request made once the scene is
//     inactive is refused. iOS does open it for a video in WebKit's full screen when the Home swipe ends. So the finger
//     coming down on the bottom edge sends the video there, unanimated, and the scene is kept active until it is there
//     (SmallWindow). Where the finger is gone before that, the sound goes on.
// Both ways are those of the Compass browser for iPhone (Copyright 2026 The Compass Authors, a BSD-style licence:
// docs/third-party/compass-license.txt), written anew here for one page and YouTube's player.
//
// What happened is counted for the mini PC, in times only, never the video (AwayLog).
@MainActor
enum Leaving {
    static let handler = "ytp"
    static var web: WKWebView? { get { playingWeb ?? YouTubeApp.Background.shared.webView } set { playingWeb = newValue } }
    private weak static var playingWeb: WKWebView?
    /// As the page last said.
    fileprivate(set) static var playing = false
    fileprivate(set) static var mode = "inline"
    /// Went to the small window, and has not been in the page since.
    fileprivate(set) static var small = false
    /// Paused by its own move to full screen, as the page tells it, and not played since.
    fileprivate(set) static var cut = false
    private static var observers: [NSObjectProtocol] = []

    static func attach(to ucc: WKUserContentController) {
        if let script, !ucc.userScripts.contains(where: { $0.source == script.source }) { ucc.addUserScript(script) }
        ucc.removeScriptMessageHandler(forName: handler, contentWorld: InstagramFilter.world)
        ucc.add(Receiver(), contentWorld: InstagramFilter.world, name: handler)
    }

    static let script: WKUserScript? = {
        guard let url = Bundle.main.url(forResource: "yt-leave", withExtension: "js"), let source = try? String(contentsOf: url, encoding: .utf8) else {
            assertionFailure("missing yt-leave")
            return nil
        }
        return WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: InstagramFilter.world)
    }()

    /// Before any web view is in a window: WebKit's own observers of the scene then come after these.
    /// False when the way before this one is to be used (the UI tests' measure).
    static func start() -> Bool {
        guard observers.isEmpty else { return true }
        #if DEBUG
        // The UI tests' measures of WebKit with nothing of ours, and of the way before this one (YouTubeApp.Background).
        let args = ProcessInfo.processInfo.arguments
        if args.contains("-ytNoBackground") { return true }
        if args.contains("-ytOldBackground") { return false }
        #endif
        func on(_ name: Notification.Name, _ run: @escaping @MainActor (Notification) -> Void) {
            observers.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { note in
                MainActor.assumeIsolated {
                    // The small window is a scene of the app as well, which comes and goes: only the app's own counts.
                    if let scene = note.object as? UIScene, !(scene.delegate is SceneDelegate) { return }
                    run(note)
                }
            })
        }
        on(UIScene.willDeactivateNotification) { _ in SmallWindow.shared.sceneDeactivates() }
        on(UIScene.didEnterBackgroundNotification) { _ in left() }
        // The scene still counts as in the background while it says this.
        on(UIScene.willEnterForegroundNotification) { note in
            let scene = note.object as? UIScene
            DispatchQueue.main.async { MainActor.assumeIsolated { if scene?.activationState != .background { Shelter.shared.back() } } }
        }
        on(UIScene.didActivateNotification) { _ in inFront() }
        on(UIApplication.protectedDataWillBecomeUnavailableNotification) { _ in Lock.shared.locked("data") }
        Lock.shared.start()
        SmallWindow.shared.start()
        return true
    }

    static func run(_ js: String, _ done: ((Any?) -> Void)? = nil) {
        guard let web else { done?(nil); return }
        web.__evaluateJavaScript("globalThis.__ytSleep && __ytSleep.ours(); globalThis.__ytLeave ? \(js) : null", inFrame: nil, in: InstagramFilter.world) { value, _ in
            done?(value)
        }
    }

    private static func left() {
        // Left halfway to full screen, WebKit has paused the video: it was playing, and plays on.
        let cut = Self.cut && !playing && mode != "picture-in-picture"
        guard let web, playing || cut || mode == "picture-in-picture" else { return }
        let window = mode == "picture-in-picture"
        AwayLog.shared.start(window: window)
        Lock.shared.appLeft()
        run("__ytLeave.leaving()")
        // Its window needs the view where it is, and keeps the video playing itself.
        if !window { Shelter.shared.take(web) }
        if cut { Shelter.shared.soundChanged(false); Lock.shared.playOn(tries: 5) }
    }

    private static func inFront() {
        Shelter.shared.back()
        SmallWindow.shared.back()
        AwayLog.shared.back()
        Lock.shared.appBack()
    }

    fileprivate static func heard(_ m: [String: Any]) {
        let kind = m["t"] as? String ?? ""
        if let now = m["mode"] as? String {
            mode = now
            if now == "picture-in-picture" { small = true } else if now == "inline" { small = false }
            if now == "fullscreen", kind == "mode" { SmallWindow.shared.calm() }
        }
        let at = (m["at"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } ?? Date()
        switch kind {
        case "state":
            playing = m["playing"] as? Bool ?? false
            if playing { SmallWindow.shared.warmUp() }
            Shelter.shared.soundChanged(playing)
        case "mode":
            AwayLog.shared.add(mode == "picture-in-picture" ? "window" : mode == "inline" ? "page" : "full", at)
            // Left and back so quickly that the window opens only now, over the app: into the page with it. (One he opened
            // himself is not the app's to move, and the page leaves it.)
            if mode == "picture-in-picture", UIApplication.shared.applicationState == .active { SmallWindow.shared.back() }
        case "pause":
            cut = m["cut"] as? Bool == true && Lock.shared.leaving // later than that it is the lock screen's, and his
            AwayLog.shared.add(Lock.shared.paused(at, cut: cut) ? "syspause" : "pause", at)
        case "play": cut = false; AwayLog.shared.add("play", at)
        case "ended": AwayLog.shared.add("ended", at)
        case "still": AwayLog.shared.count("away:still")
        case "closed":
            // Full screen closed by hand: whether it was playing, the pauses and the silence (ms) after, and whether it plays.
            let n = ["was", "pauses", "silence", "on"].map { "\"\($0)\":\(m[$0] as? Int ?? 0)" }.joined(separator: ",")
            #if DEBUG
            NSLog("CLOSED {%@}", n)
            #endif
            Feed.shared.beat("full:closed", data: "{\(n)}")
        default: break
        }
    }

    private final class Receiver: NSObject, WKScriptMessageHandler {
        func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
            MainActor.assumeIsolated {
                guard message.frameInfo.isMainFrame, let m = message.body as? [String: Any], let from = message.webView else { return }
                if from !== Leaving.web { guard m["playing"] as? Bool == true else { return }; Leaving.web = from }
                Leaving.heard(m)
            }
        }
    }
}

// MARK: - The sound

/// The web view of a page that is playing, in a window of no scene while the app is away, a picture of it in its place
/// (the app switcher's). The page is not told, paused or laid out anew.
@MainActor
final class Shelter {
    static let shared = Shelter()
    private let window: UIWindow = {
        let w = UIWindow(frame: .zero)
        w.windowScene = nil
        w.isUserInteractionEnabled = false
        return w
    }()
    private weak var view: WKWebView?
    private weak var parent: UIView?
    private var picture: UIView?
    private var constraints: [NSLayoutConstraint] = []
    private var task: UIBackgroundTaskIdentifier = .invalid
    var isUsed: Bool { view != nil }

    func take(_ web: WKWebView) {
        guard view == nil, let from = web.superview, web.window != nil else { return }
        view = web; parent = from
        constraints = from.constraints.filter { $0.firstItem === web || $0.secondItem === web }
        let frame = web.frame, index = from.subviews.firstIndex(of: web) ?? 0
        if let shot = web.snapshotView(afterScreenUpdates: false) {
            shot.frame = frame
            from.insertSubview(shot, at: index + 1)
            picture = shot
        }
        window.frame = CGRect(origin: .zero, size: frame.size) // the same size: nothing is laid out anew
        web.translatesAutoresizingMaskIntoConstraints = true
        window.addSubview(web)
        web.frame = CGRect(origin: .zero, size: frame.size)
        AwayLog.shared.add("kept")
    }

    func back() {
        endTask()
        guard let web = view else { return }
        view = nil
        if web.superview === window, let parent {
            web.translatesAutoresizingMaskIntoConstraints = false
            if let picture, picture.superview === parent { parent.insertSubview(web, belowSubview: picture) } else { parent.insertSubview(web, at: 0) }
            NSLayoutConstraint.activate(constraints)
            parent.layoutIfNeeded()
        }
        constraints = []
        picture?.removeFromSuperview(); picture = nil
    }

    /// Paused while away: the view stays for as long as iOS lets the app run, so play on the lock screen goes on from
    /// there; then WebKit has its page back and suspends it as it would have.
    func soundChanged(_ playing: Bool) {
        guard isUsed else { return }
        if playing { return endTask() }
        guard task == .invalid else { return }
        task = UIApplication.shared.beginBackgroundTask(withName: "youtube-paused") { [weak self] in
            MainActor.assumeIsolated { AwayLog.shared.add("let-go"); self?.back() }
        }
    }

    private func endTask() {
        guard task != .invalid else { return }
        UIApplication.shared.endBackgroundTask(task)
        task = .invalid
    }
}

// MARK: - The lock

/// The side button. A pause in the moment the phone locks is the system's, and is answered by playing on; any other pause
/// is his and stays. iOS tells an app of the lock in more than one way and none on every phone, so each is listened to:
/// the lock itself, the phone's data closing, and the screen going dark (UIScreen.brightness reads 0 then).
@MainActor
final class Lock {
    static let shared = Lock()
    static let window: TimeInterval = 2.5
    private var away = false
    private var leftAt = Date.distantPast, lockedAt = Date.distantPast, litAt = Date.distantPast, pausedAt = Date.distantPast
    private var timer: Timer?

    func start() {
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, _, _, _ in
            DispatchQueue.main.async { MainActor.assumeIsolated { if UIScreen.main.brightness <= 0.01 { Lock.shared.locked("screen") } } }
        }, "com.apple.springboard.lockstate" as CFString, nil, .deliverImmediately)
    }

    func appLeft() {
        away = true; leftAt = Date(); pausedAt = .distantPast
        litAt = Self.lit ? Date() : litAt
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in MainActor.assumeIsolated { Lock.shared.look() } }
    }

    func appBack() { away = false; timer?.invalidate(); timer = nil; lockedAt = .distantPast }

    static var lit: Bool { UIScreen.main.brightness > 0.01 }

    private func look() {
        if Self.lit { litAt = Date() } else if Date().timeIntervalSince(litAt) < 2.2 { locked("dark") }
    }

    func locked(_ how: String) {
        guard away || Leaving.playing else { return }
        guard Date().timeIntervalSince(lockedAt) > 5 else { return }
        lockedAt = Date()
        AwayLog.shared.add("lock-" + how)
        // The pause can come before the word of the lock.
        if away, Date().timeIntervalSince(pausedAt) < 1.5 { AwayLog.shared.add("syspause", pausedAt); playOn() }
    }

    /// Not away, or only just.
    var leaving: Bool { !away || Date().timeIntervalSince(leftAt) < 3 }

    /// Whether the system paused it, and then it plays on.
    func paused(_ at: Date, cut: Bool) -> Bool {
        pausedAt = at
        guard away else { return false }
        if cut { playOn(tries: 5); return true }
        let now = Date()
        let system = now.timeIntervalSince(lockedAt) < Self.window || now.timeIntervalSince(leftAt) < 1.5
            || (!Self.lit && now.timeIntervalSince(litAt) < 2.2)
        if system { playOn() }
        return system
    }

    /// Where it is first; if that is refused (the small window, closed by the lock), in the page.
    func playOn(tries: Int = 1) {
        pausedAt = .distantPast
        guard away else { return }
        Leaving.run("__ytLeave.resume(false)")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { MainActor.assumeIsolated { if !Leaving.playing { Leaving.run("__ytLeave.resume(true)") } } }
        guard tries > 1 else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { MainActor.assumeIsolated { if self.away, !Leaving.playing { self.playOn(tries: tries - 1) } } }
    }
}

// MARK: - The small window

@MainActor
final class SmallWindow {
    static let shared = SmallWindow()

    /// A video on its way to full screen for a Home swipe.
    @MainActor private final class Going {
        let window: UIWindow
        let start = Date()
        let windows: [UIWindow] // WebKit's full screen has a window of its own
        var entered = true
        init(_ window: UIWindow) { self.window = window; windows = window.windowScene?.windows ?? [] }

        private var newWindows: [UIWindow] { (window.windowScene?.windows ?? []).filter { w in !windows.contains { $0 === w } } }
        /// The page hears "full screen" before the video is up.
        var shown: Bool { newWindows.first?.rootViewController?.presentedViewController.map { !$0.isBeingPresented } ?? false }
    }
    private var going: Going?
    /// iOS is putting the video of the small window back into WebKit's full screen (its own "back to the page").
    private var restoring: Bool {
        guard let own = Leaving.web?.window else { return false }
        return (own.windowScene?.windows ?? []).contains { $0 !== own && $0.rootViewController?.presentedViewController?.isBeingPresented == true }
    }
    private var returns = 0
    private var warm: AVPlayerViewController?
    private var keyObserver: NSObjectProtocol?

    func start() {
        keyObserver = NotificationCenter.default.addObserver(forName: UIWindow.didBecomeKeyNotification, object: nil, queue: nil) { note in
            MainActor.assumeIsolated { if let w = note.object as? UIWindow { HomeSwipe.shared.watch(w) } }
        }
        HomeSwipe.shared.atEdge = { [weak self] window in self?.begin(window) }
        HomeSwipe.shared.lifted = { [weak self] moved in
            guard let self else { return }
            guard moved, let this = self.going else { return self.callOff() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { MainActor.assumeIsolated { if self.going === this { self.callOff() } } }
        }
    }

    /// AVKit's player takes a moment to load the first time, too long for a quick flick: the app stood still for it (over
    /// two seconds on a slow device), and iOS opened no window. So it is shown once as soon as a video plays, empty, in a
    /// window behind the page, and taken away again: loaded, laid out and presented, which is what takes the time.
    func warmUp() {
        guard warm == nil, going == nil, Leaving.mode == "inline", let own = Leaving.web?.window, let scene = own.windowScene, scene.activationState == .foregroundActive else { return }
        let player = AVPlayerViewController()
        warm = player
        player.loadViewIfNeeded()
        let window = UIWindow(windowScene: scene)
        window.windowLevel = own.windowLevel - 1
        window.isUserInteractionEnabled = false
        window.accessibilityElementsHidden = true
        window.rootViewController = UIViewController()
        window.isHidden = false
        player.modalPresentationStyle = .fullScreen
        window.rootViewController?.present(player, animated: false) {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                MainActor.assumeIsolated { player.dismiss(animated: false) { window.isHidden = true; window.windowScene = nil } }
            }
        }
    }

    /// AVKit pauses the video whenever its full screen ends, and again until the end is over; its player has a setting for
    /// that, which WebKit leaves on. Off from the moment the player is there. Without the setting all is as it was: the
    /// pause is answered by playing on (yt-leave.js).
    func calm() {
        calming?.invalidate()
        let start = Date()
        func look() -> Bool {
            for w in Leaving.web?.window?.windowScene?.windows ?? [] {
                var next: [UIViewController] = [w.rootViewController].compactMap { $0 }
                while let c = next.popLast() {
                    next += c.children + [c.presentedViewController].compactMap { $0 }
                    guard let player = c as? AVPlayerViewController, player !== warm else { continue }
                    let can = player.responds(to: NSSelectorFromString("setCanPausePlaybackWhenExitingFullScreen:"))
                    if can { player.setValue(false, forKey: "canPausePlaybackWhenExitingFullScreen") }
                    #if DEBUG
                    if !can { NSLog("AWAY the player has no such setting") }
                    #endif
                    return true
                }
            }
            return false
        }
        if look() { return }
        let t = Timer(timeInterval: 0.02, repeats: true) { t in MainActor.assumeIsolated { if look() || Date().timeIntervalSince(start) > 4 { t.invalidate() } } }
        RunLoop.main.add(t, forMode: .common)
        RunLoop.main.add(t, forMode: .tracking)
        calming = t
    }
    private var calming: Timer?

    private func begin(_ window: UIWindow) {
        guard going == nil, Leaving.playing, Leaving.mode == "inline", let web = Leaving.web, web.window === window, !AttemptLock.shared.state.locked else { return }
        let this = Going(window)
        going = this
        AwayLog.shared.swipeBegins()
        // While it moves to full screen AVKit has no place on the screen for the video, so it does not move.
        UIView.setAnimationsEnabled(false)
        calm()
        Leaving.run("__ytLeave.enter()") { answer in MainActor.assumeIsolated { this.entered = answer as? String == "entered" } }
        // The finger rests there, or iOS made something else of the swipe.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { MainActor.assumeIsolated { if self.going === this { self.callOff() } } }
    }

    func sceneDeactivates() {
        // Control Center, a message on the screen or the side button deactivate the scene too: only a touch that began
        // at the bottom edge is leaving.
        guard HomeSwipe.shared.began() else { return }
        if going == nil, let window = Leaving.web?.window { begin(window) }
        guard let this = going else { return }
        going = nil
        let from = Date()
        // The scene stays active while this runs. The run loop's touch mode leaves out what the app does otherwise;
        // WebKit answers in it.
        func wait(_ seconds: TimeInterval, until done: () -> Bool) -> Bool {
            let start = Date()
            while !done() {
                guard Date().timeIntervalSince(start) < seconds else { return false }
                RunLoop.current.run(mode: .tracking, before: Date().addingTimeInterval(0.005))
            }
            return true
        }
        // With the video up in time, iOS opens the window as the app leaves. Later than that it opens none, and the sound
        // goes on; but left halfway to full screen, WebKit pauses the video, so it is waited for either way.
        #if DEBUG
        let most = ProcessInfo.processInfo.arguments.contains("-ytLeaveHalfway") ? 0.02 : 1.2 // (a UI test)
        #else
        let most = 1.2
        #endif
        let shown = wait(most) { !this.entered || this.shown } && this.entered
        UIView.setAnimationsEnabled(true)
        if shown { _ = wait(0.05) { false } } // AVKit looks at the scene now
        AwayLog.shared.swipe(["swipe-before": from.timeIntervalSince(this.start) * 1000, "swipe-wait": Date().timeIntervalSince(from) * 1000,
                              "swipe-speed": HomeSwipe.shared.speed, "swipe-full": shown ? 1 : 0, "swipe-asked": Leaving.mode == "fullscreen" ? 1 : 0,
                              "swipe-wide": this.window.bounds.width > this.window.bounds.height ? 1 : 0])
    }

    /// Not leaving after all: back into the page as soon as the video is up (WebKit does not turn round before).
    private func callOff() {
        guard let this = going else { return }
        going = nil
        Task { @MainActor in
            while this.entered, !this.shown, Date().timeIntervalSince(this.start) < 1.5 { try? await Task.sleep(nanoseconds: 10_000_000) }
            if self.going == nil, UIApplication.shared.applicationState == .active { Leaving.run("__ytLeave.back(true)") }
            try? await Task.sleep(nanoseconds: 400_000_000)
            if self.going == nil { UIView.setAnimationsEnabled(true) }
        }
    }

    /// The app is in front again.
    func back() {
        returns += 1
        let this = returns
        guard Leaving.small else { Leaving.run("__ytLeave.back(\(Leaving.cut))"); return }
        Task { @MainActor in
            // The scene is wholly in front, for AVKit; and by then iOS has begun its own way back, if it is to. That one ends
            // in full screen and has to be over first: crossed by ours, WebKit believed the video to be in full screen from
            // then on, and no later swipe opened the window.
            let start = Date()
            var own = false
            func passed() -> TimeInterval { Date().timeIntervalSince(start) }
            while passed() < 0.5, !own {
                own = self.restoring || Leaving.mode == "fullscreen"
                try? await Task.sleep(nanoseconds: 15_000_000)
            }
            if own {
                while passed() < 3, self.restoring { try? await Task.sleep(nanoseconds: 15_000_000) }
                try? await Task.sleep(nanoseconds: 800_000_000) // and the window closes (0.6 s); the page does not hear of either
            }
            guard self.returns == this, UIApplication.shared.applicationState == .active else { return }
            let moved = await self.ask("__ytLeave.back()") as? String == "moved"
            guard moved else { return }
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            guard self.returns == this, UIApplication.shared.applicationState == .active else { return }
            guard await self.ask("__ytLeave.inWindow()") as? Bool == true else { return }
            await self.anew()
        }
    }

    private func ask(_ js: String) async -> Any? {
        await withCheckedContinuation { (c: CheckedContinuation<Any?, Never>) in Leaving.run(js) { c.resume(returning: $0) } }
    }

    /// Should the video not come out of its window: the page anew, at the same second, rather than a black picture.
    private func anew() async {
        AwayLog.shared.count("away:stuck")
        let second = await ask("__ytLeave.second()") as? Int ?? 0
        guard let web = Leaving.web, let url = web.url, var parts = URLComponents(url: url, resolvingAgainstBaseURL: false), url.path == "/watch" else { Leaving.web?.reload(); return }
        parts.queryItems = (parts.queryItems ?? []).filter { $0.name != "t" } + [URLQueryItem(name: "t", value: "\(second)s")]
        web.load(URLRequest(url: parts.url ?? url))
    }
}

/// Knows the Home swipe by where the last touch began. Its recognizer never recognizes anything and takes no touch.
@MainActor
private final class HomeSwipe: NSObject, UIGestureRecognizerDelegate {
    static let shared = HomeSwipe()
    /// A finger is down on the very edge, where the page has nothing to tap.
    var atEdge: ((UIWindow) -> Void)?
    /// It lifted and iOS had not taken the touch; whether it had moved.
    var lifted: ((Bool) -> Void)?
    fileprivate var touched: Date?
    /// Upwards, in points a second.
    fileprivate(set) var speed: Double = 0

    /// Whether a touch began at the bottom edge just now (asked once).
    func began() -> Bool {
        defer { touched = nil }
        return touched.map { Date().timeIntervalSince($0) < 1 } ?? false
    }

    func watch(_ window: UIWindow) {
        guard !(window.gestureRecognizers ?? []).contains(where: { $0 is Recognizer }) else { return }
        let r = Recognizer()
        r.cancelsTouchesInView = false
        r.delaysTouchesEnded = false
        r.delegate = self
        window.addGestureRecognizer(r)
    }

    func gestureRecognizer(_: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith _: UIGestureRecognizer) -> Bool { true }

    private final class Recognizer: UIGestureRecognizer {
        private var from: CGFloat = 0
        private var began: TimeInterval = 0
        private func height(_ t: UITouch) -> CGFloat { (t.window?.bounds.height ?? 0) - t.location(in: t.window).y }

        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
            guard let touch = touches.first, let window = touch.window else { state = .failed; return }
            from = height(touch); began = touch.timestamp
            HomeSwipe.shared.touched = from < 50 ? Date() : nil
            HomeSwipe.shared.speed = 0
            guard from < 50 else { state = .failed; return }
            if from < 20 { HomeSwipe.shared.atEdge?(window) }
        }
        override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
            guard let touch = touches.first, touch.timestamp > began else { return }
            HomeSwipe.shared.speed = (height(touch) - from) / (touch.timestamp - began)
        }
        override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
            state = .failed
            guard let touch = touches.first else { return }
            HomeSwipe.shared.lifted?(height(touch) - from > 10)
        }
        override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { state = .failed }
    }
}

// MARK: - What happened

/// One absence with a video playing, for the mini PC: what happened and when, in milliseconds from leaving, and the
/// silence between a pause and the next play. No title, no address. Sent as a heartbeat 15 seconds in, and again on
/// return: "away:window" (the small window opened), "away:sound" (sound only).
@MainActor
final class AwayLog {
    static let shared = AwayLog()
    private var from: Date?
    private var events: [(String, Double)] = []
    private var pausedAt: Date?
    private var gap: Double = 0
    private var window = false
    private var swipe: [String: Double] = [:]
    private var swipeAt = Date.distantPast
    /// The silence since the swipe began, which can begin before the app is away (`from`), up to the play that ended it.
    private var silent: Double = 0
    private var silentFrom: Date?
    private var heardFrom = Date.distantPast

    /// A swipe begins: the silence is counted from here.
    func swipeBegins() { silent = 0; silentFrom = nil; heardFrom = Date() }

    func start(window: Bool) {
        if Date().timeIntervalSince(heardFrom) > 5 { swipeBegins() }
        from = Date(); events = []; pausedAt = nil; gap = 0; self.window = window
        if Date().timeIntervalSince(swipeAt) > 5 { swipe = [:] }
        let mine = from
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { MainActor.assumeIsolated { if self.from == mine { self.send(back: false) } } }
    }

    func add(_ what: String, _ at: Date = Date()) {
        if what == "pause" || what == "syspause", silentFrom == nil, at > heardFrom { silentFrom = at }
        if what == "play", let p = silentFrom { silent += max(0, at.timeIntervalSince(p) * 1000); silentFrom = nil }
        guard let from else { return }
        if what == "window" { window = true }
        if what == "pause" || what == "syspause" { if pausedAt == nil { pausedAt = at } }
        if what == "play", let p = pausedAt { gap += at.timeIntervalSince(p) * 1000; pausedAt = nil }
        if events.count < 24 { events.append((what, at.timeIntervalSince(from) * 1000)) }
    }

    func swipe(_ numbers: [String: Double]) { swipe = numbers; swipeAt = Date() }

    func back() {
        guard from != nil else { return }
        add("back")
        send(back: true)
        // What the return itself does to the video is the end of the story: a pause within the next seconds.
        let mine = from
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { MainActor.assumeIsolated { if self.from == mine { self.send(back: true); self.from = nil } } }
    }

    func count(_ state: String) { Feed.shared.beat(state) }

    /// Flat numbers, as the mini PC takes them.
    var numbers: [String: Double] {
        var out = swipe
        for (i, e) in events.enumerated() { out[String(format: "e%02d-%@", i + 1, e.0)] = e.1.rounded() }
        out["gap"] = gap.rounded()
        out["silence"] = silent.rounded()
        out["silence-on"] = silentFrom == nil ? 0 : 1 // it had not ended yet
        out["e-window"] = window ? 1 : 0
        return out.mapValues { $0.isFinite ? $0.rounded() : 0 }
    }

    private func send(back: Bool) {
        guard let data = try? JSONSerialization.data(withJSONObject: numbers, options: .sortedKeys), let json = String(data: data, encoding: .utf8) else { return }
        #if DEBUG
        NSLog("AWAY %@ %@", window ? "window" : "sound", json)
        UserDefaults.standard.set((window ? "window " : "sound ") + json, forKey: "away.last")
        #endif
        Feed.shared.beat(window ? "away:window" : "away:sound", data: json)
    }
}
