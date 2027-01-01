import UIKit
import WebKit

// A look at the playing video now and then: one small picture of it every `every` seconds, judged on the phone by the
// judges every other picture goes through (Classifier). It only notes: nothing here touches the player or the page, and
// nothing is shown. A clean picture is dropped at once. A video with enough pictures over the line is reported once,
// when it is over or left, to the mini PC over the feed's own private route (Feed), with its id, channel, times, scores and two small pictures, for
// a second look there; nothing goes anywhere else. In the small floating window, full screen or with the screen off
// there is nothing to take a picture of: that is counted as not seen.
@MainActor
final class VideoLook {
    static let shared = VideoLook()

    /// Seconds between two pictures: the one number to tune.
    static let every: TimeInterval = 25
    /// A picture's line: the picture judges' own (YouTube's thumbnails), and the revealing-clothing judge's. Reported when
    /// at least `least` pictures and `share` of all the video's pictures are over it: how much of the video, never one shot.
    struct Line { var explicit = 0.3, sexy = 0.45, combined = 0.6, revealing = 0.6, least = 3, share = 0.3 }
    static let line = Line()

    static func isOver(_ s: [String: Double], _ l: Line = line) -> Bool {
        let explicit = (s["Porn"] ?? 0) + (s["Hentai"] ?? 0), sexy = s["Sexy"] ?? 0
        return explicit >= l.explicit || sexy >= l.sexy || explicit + sexy >= l.combined || (s["Revealing"] ?? 0) >= l.revealing
    }
    static func isReport(over: Int, of all: Int, _ l: Line = line) -> Bool {
        over >= l.least && all > 0 && Double(over) / Double(all) >= l.share
    }

    private struct Seen { let id: String; var channel = ""; var shots: [(t: Int, s: [String: Double], over: Bool)] = []; var pictures: [(score: Double, jpeg: String)] = []; var unseen = 0; var sent = false }
    private var now: Seen?
    private var timer: Timer?
    private var busy = false
    private var still = 0 // looks in a row with nothing playing
    private weak var web: WKWebView?

    func start(_ web: WKWebView) {
        self.web = web
        guard timer == nil else { return }
        timer = Timer.scheduledTimer(withTimeInterval: Self.every, repeats: true) { _ in MainActor.assumeIsolated { VideoLook.shared.look() } }
        timer?.tolerance = 5
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in MainActor.assumeIsolated { VideoLook.shared.finish() } }
    }

    /// Where the video is on the page, which one, whose, and how far in; nil when none plays. Read only.
    static let whereScript = """
    (() => { const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
      const id = new URLSearchParams(location.search).get('v');
      if (!v || !id || location.pathname !== '/watch' || v.paused || v.ended || v.readyState < 2) return null;
      const r = v.getBoundingClientRect(), c = document.querySelector('.slim-owner-channel-name, .ytVideoSubtitleViewModelBoldSubstring');
      const away = document.hidden || v.webkitPresentationMode && v.webkitPresentationMode !== 'inline' || r.bottom < 60 || r.top > innerHeight - 60 || document.querySelector('.ad-showing');
      return { id, t: Math.round(v.currentTime), channel: c ? c.textContent.trim().split('\\n')[0].slice(0, 100) : '', away: !!away, x: r.left, y: Math.max(0, r.top), width: r.width, height: Math.min(innerHeight, r.bottom) - Math.max(0, r.top) }; })()
    """

    private func look() {
        guard !busy, let web, !AttemptLock.shared.state.locked else { return } // (no picture is shown in the sound-only hour)
        // A warm phone or one saving its battery is left alone.
        let p = ProcessInfo.processInfo
        guard !p.isLowPowerModeEnabled, p.thermalState == .nominal || p.thermalState == .fair else { FilterStats.shared.count("look-rested"); return }
        web.__evaluateJavaScript(Self.whereScript, inFrame: nil, in: InstagramFilter.world) { [weak self] value, _ in
            guard let self else { return }
            guard let at = value as? [String: Any], let id = at["id"] as? String else {
                self.still += 1
                if self.still == 2 { self.finish() } // over, paused for a while, or another page
                return
            }
            self.still = 0
            if self.now?.id != id { self.finish(); self.now = Seen(id: id) }
            self.now?.channel = at["channel"] as? String ?? ""
            let size = (at["width"] as? Double ?? 0, at["height"] as? Double ?? 0)
            guard at["away"] as? Bool == false, web.window != nil, UIApplication.shared.applicationState == .active, size.0 > 100, size.1 > 60 else {
                self.now?.unseen += 1
                FilterStats.shared.count("look-unseen")
                return
            }
            self.busy = true
            let config = WKSnapshotConfiguration()
            config.rect = CGRect(x: at["x"] as? Double ?? 0, y: at["y"] as? Double ?? 0, width: size.0, height: size.1).intersection(web.bounds)
            config.snapshotWidth = 300
            config.afterScreenUpdates = false // the picture that is there; the page is not laid out for it
            web.takeSnapshot(with: config) { [weak self] image, _ in
                guard let self else { return }
                guard let image, !InstagramFilter.isFlat(image), let data = InstagramFilter.dataURL(image) else { self.busy = false; FilterStats.shared.count("look-flat"); return }
                Classifier.shared.classify(data) { answer in
                    MainActor.assumeIsolated {
                        self.busy = false
                        guard case .scores(let s) = answer else { return FilterStats.shared.count("look-unjudged") }
                        self.take(s, at: at["t"] as? Int ?? 0, of: id, image: data)
                    }
                }
            }
        }
    }

    private func take(_ s: [String: Double], at t: Int, of id: String, image: String) {
        guard var seen = now, seen.id == id else { return }
        let over = Self.isOver(s)
        FilterStats.shared.count(over ? "look-over" : "look-clean")
        seen.shots.append((t, s, over))
        if over { // the two clearest are kept, in memory only
            seen.pictures.append((max((s["Porn"] ?? 0) + (s["Hentai"] ?? 0) + (s["Sexy"] ?? 0), s["Revealing"] ?? 0), image))
            seen.pictures.sort { $0.score > $1.score }
            seen.pictures = Array(seen.pictures.prefix(2))
        }
        now = seen
    }

    /// The video is over, left or paused: its share of pictures over the line decides, once.
    private func finish() {
        guard let seen = now, !seen.sent, Self.isReport(over: seen.shots.filter(\.over).count, of: seen.shots.count) else { return }
        now?.sent = true
        now?.pictures = []
        Feed.shared.look([
            "video": seen.id, "channel": seen.channel, "every": Self.every, "unseen": seen.unseen,
            "shots": seen.shots.suffix(120).map { shot in ["t": shot.t, "over": shot.over, "s": shot.s.filter { ["Porn", "Hentai", "Sexy", "Revealing", "Attire"].contains($0.key) }.mapValues { ($0 * 1000).rounded() / 1000 }] as [String: Any] },
            "pictures": seen.pictures.map(\.jpeg),
        ])
    }
}
