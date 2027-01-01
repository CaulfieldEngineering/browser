import UIKit
import WebKit

// The YouTube app (project.yml target YouTube, Swift flag YOUTUBE_APP; Flavor.isYouTube). The Browser's code built as
// its own app beside the real YouTube app, which stays as it is: m.youtube.com in one full-window page, signed in to
// the owner's own account by him on the phone. What it adds to the shared code:
//   - YouTube's own filter (filter/shared/youtube-filter.js, the laptop's), with the laptop's settings and its YouTube
//     hide rules read from the bundled filter config (configScript); the general page guard (web-guard.js) does not
//     run here, so the video being watched is never held, judged or taken (it is out of scope of that filter).
//   - No Restricted Mode, no SafeSearch on YouTube: the PREF cookie the Browser sets is never set here.
//   - Every search and every page goes in History and the feed to the mini PC as in the Browser (app "youtube"); a
//     search with a matched word is stopped on arrival, as in the Browser, and is a row of its own.
//   - Sound goes on when the app is left or the phone is locked (Background below, yt-background.js in the page).
//   - Shorts stay off, as on the laptop: a Shorts address opens YouTube's home (rewrite) and the Shorts tab, shelves
//     and tiles are hidden (the hide rules and yt-tidy.js).
//   - YouTube's Incognito and the controls that clear or pause its history are not shown (yt-tidy.js); the app's own
//     History is the Browser's, with nothing to clear it.
enum YouTubeApp {
    static let home: URL = {
        #if DEBUG
        // The app's UI tests (ios/YouTubeUITests) open a fixture page served by the test run itself.
        if let i = ProcessInfo.processInfo.arguments.firstIndex(of: "-ytFixture"), i + 1 < ProcessInfo.processInfo.arguments.count,
           let url = URL(string: ProcessInfo.processInfo.arguments[i + 1]) { return url }
        #endif
        return URL(string: "https://m.youtube.com/")!
    }()

    /// The test fixture's host, in a Debug build started by the UI tests only (never in the phone's Release build).
    static let fixtureHost: String? = {
        #if DEBUG
        return ProcessInfo.processInfo.arguments.contains("-ytFixture") ? home.host : nil
        #else
        return nil
        #endif
    }()

    /// YouTube itself, and the Google pages that signing in to it passes through.
    static func isHost(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        if let fixtureHost, host == fixtureHost { return true }
        let on = { (d: String) in host == d || host.hasSuffix("." + d) }
        if on("youtube.com") || host == "youtu.be" || on("youtube-nocookie.com") { return true }
        return isSignIn(url)
    }

    /// Google's sign-in and consent pages (accounts.google.com and its country domains, consent.google.com), and
    /// www.google.com only for its sign-in paths. Nothing else of Google opens here.
    static func isSignIn(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased(), url.scheme?.lowercased() == "https" else { return false }
        if host == "accounts.google.com" || host.hasPrefix("accounts.google.") || host == "accounts.youtube.com" { return true }
        if host == "consent.google.com" || host == "gds.google.com" { return true }
        if host == "www.google.com" || host == "google.com" {
            let path = url.path.lowercased()
            return path.hasPrefix("/accounts/") || path.hasPrefix("/signin") || path.hasPrefix("/sorry/")
        }
        return false
    }

    static func isYouTube(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        return host == "youtube.com" || host.hasSuffix(".youtube.com") || host == "youtu.be"
    }

    /// YouTube's home page (m.youtube.com/, with or without its own query).
    static func isHome(_ url: URL) -> Bool {
        guard isYouTube(url) else { return false }
        return url.path.isEmpty || url.path == "/"
    }

    /// Shorts are off, as on the laptop (the filter config's YouTube hide rule blocks /shorts): any Shorts address
    /// opens YouTube's home instead. nil for anything else.
    static func rewrite(_ url: URL) -> URL? {
        guard isYouTube(url) else { return nil }
        let first = url.path.lowercased().split(separator: "/").first.map(String.init) ?? ""
        guard first == "shorts" else { return nil }
        return URL(string: "https://" + (url.host?.lowercased() == "youtu.be" ? "m.youtube.com" : (url.host ?? "m.youtube.com")) + "/")
    }

    /// A link handed to the app (ceyoutube://open?url=<address>, youtube.com and youtu.be addresses, or YouTube's own
    /// youtube://<path> links) as the address to open, or nil when it is not YouTube.
    static func address(handed url: URL) -> URL? {
        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == "http" || scheme == "https" { return isYouTube(url) ? url : nil }
        if scheme == "ceyoutube" {
            guard let value = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "url" })?.value,
                  let inner = URL(string: value), ["http", "https"].contains(inner.scheme?.lowercased() ?? "") else { return nil }
            return isYouTube(inner) ? inner : nil
        }
        if scheme == "youtube" || scheme == "vnd.youtube" {
            // youtube://watch?v=ID, youtube://www.youtube.com/watch?v=ID, vnd.youtube:ID
            if scheme == "vnd.youtube" {
                let rest = url.absoluteString.dropFirst("vnd.youtube:".count).drop(while: { $0 == "/" })
                let id = rest.prefix(while: { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" })
                return id.isEmpty ? nil : URL(string: "https://m.youtube.com/watch?v=" + id)
            }
            var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
            var path = (parts?.host ?? "") + (parts?.path ?? "")
            if path.hasPrefix("www.youtube.com") || path.hasPrefix("m.youtube.com") || path.hasPrefix("youtube.com") { path = String(path.drop(while: { $0 != "/" })) }
            if !path.hasPrefix("/") { path = "/" + path }
            parts?.scheme = "https"; parts?.host = "m.youtube.com"; parts?.path = path
            return parts?.url
        }
        return nil
    }

    /// The address to share for the page shown: a video as https://youtu.be/<id> (with its start time), any other
    /// YouTube page at www.youtube.com without YouTube's tracking values.
    static func shareAddress(_ url: URL) -> URL {
        #if YOUTUBE_APP
        if HistoryRecorder.stoppedOnArrival(url) { return home } // a stopped search has no address to share
        #endif
        guard isYouTube(url), var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return url }
        let items = parts.queryItems ?? []
        if url.path == "/watch", let id = items.first(where: { $0.name == "v" })?.value, !id.isEmpty {
            var out = URLComponents()
            out.scheme = "https"; out.host = "youtu.be"; out.path = "/" + id
            if let t = items.first(where: { $0.name == "t" })?.value { out.queryItems = [URLQueryItem(name: "t", value: t)] }
            return out.url ?? url
        }
        parts.host = "www.youtube.com"
        let kept = items.filter { !["pp", "ra", "si", "feature", "app", "persist_app", "noapp"].contains($0.name) }
        parts.queryItems = kept.isEmpty ? nil : kept
        return parts.url ?? url
    }

    // MARK: - The filter's settings, the laptop's

    /// The laptop's settings for YouTube, from the bundled filter config (filter/config/filter-config.json, the source
    /// of the signed config the laptop runs): its `youtube` block for youtube-filter.js, and its hide rules (Shorts) for
    /// hide-engine.js. Run before them, in the filter's world.
    static let configScript: String = {
        guard let url = Bundle.main.url(forResource: "filter-config", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            assertionFailure("filter-config.json is not in the YouTube app")
            return ""
        }
        func json(_ v: Any?) -> String {
            guard let v, JSONSerialization.isValidJSONObject(v), let d = try? JSONSerialization.data(withJSONObject: v), let s = String(data: d, encoding: .utf8) else { return "null" }
            return s
        }
        return "globalThis.__youtubeConfig = \(json(obj["youtube"]));\nglobalThis.__ytHideRules = \(json(obj["hideRules"]));\nglobalThis.__ytTuning = \(json(obj["tuning"]));"
    }()

    /// After hide-rules.js: the laptop's hide rules as the whole set (as the laptop's config gate hands them in).
    static let hideRulesScript = "if (globalThis.FilterHideRules && globalThis.__ytHideRules) globalThis.__filterHideRules = globalThis.FilterHideRules.fromConfig(globalThis.__ytHideRules, globalThis.__ytTuning);"

    // MARK: - Picture in picture and the share sheet (the menu)

    /// The video on the page goes into picture in picture (WebKit's own, as from the full-screen player's button).
    static let pictureInPictureScript = """
    (() => { const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
      if (!v) return 'none';
      if (v.webkitPresentationMode === 'picture-in-picture') { v.webkitSetPresentationMode('inline'); return 'inline'; }
      if (!v.webkitSupportsPresentationMode || !v.webkitSupportsPresentationMode('picture-in-picture')) return 'unsupported';
      if (v.paused) v.play().catch(() => {});
      v.webkitSetPresentationMode('picture-in-picture'); return 'pip'; })()
    """

    // MARK: - Sound when the app is left or the phone is locked

    /// WebKit pauses a video with sound when its app leaves the screen or the phone locks (a video is not audio to it),
    /// and YouTube's page pauses itself when it hears the page is hidden. The page script (yt-background.js, in the
    /// page's own world) keeps YouTube from hearing it; this asks the page, just after the app has left the screen, to
    /// play again the video that was playing when it left, a few times in the first two seconds and then never again,
    /// so a pause from the lock screen's controls stays a pause. With the audio session in playback
    /// (AppDelegate) and UIBackgroundModes audio, the sound then goes on, the lock screen's controls with it.
    final class Background {
        static let shared = Background()
        weak var webView: WKWebView?
        private var task: UIBackgroundTaskIdentifier = .invalid
        private var started = false
        /// The moments after leaving at which the page is asked (seconds).
        static let resumeAt: [TimeInterval] = [0.1, 0.35, 0.8, 1.5, 2.5]

        func start() {
            guard !started else { return }
            started = true
            #if YOUTUBE_APP
            // The small window and the sound (ios/YouTube/Leaving.swift). Below: the way before it, for the UI tests.
            if MainActor.assumeIsolated({ Leaving.start() }) { return }
            #endif
            let nc = NotificationCenter.default
            nc.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in self?.ask("leaving") }
            nc.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in self?.left() }
            nc.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in self?.ask("back"); self?.endTask() }
        }

        private func left() {
            endTask()
            // A little time, so the asks below are made even if nothing is playing yet to keep the app awake.
            task = UIApplication.shared.beginBackgroundTask(withName: "youtube-resume") { [weak self] in self?.endTask() }
            for delay in Self.resumeAt {
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in self?.ask("resume") }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + (Self.resumeAt.last ?? 2) + 1) { [weak self] in self?.endTask() }
        }

        private func ask(_ what: String) {
            webView?.evaluateJavaScript("window.__ytBg ? window.__ytBg.\(what)() : 'none'", completionHandler: nil)
        }

        private func endTask() {
            guard task != .invalid else { return }
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
    }
}
