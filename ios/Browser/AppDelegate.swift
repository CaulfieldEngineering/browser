import AVFoundation
import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Video and sound keep playing when the app is left or the screen is off, and a playing video can go into
        // picture in picture. With UIBackgroundModes audio in Info.plist.
        // History and the feed to the mini PC (History/): send what waited, and say while the browser is in use.
        Feed.shared.start()
        AttemptLock.shared.start()
        // With the heartbeat on leaving: how the filter ran (how long pictures waited, the judges' speed, restarts).
        // Timing only, and only when pictures were judged today (FilterStats.timing).
        Heartbeat.timing = {
            let t = FilterStats.shared.timing()
            guard (t["judged"] as? Int ?? 0) + (t["judged-again"] as? Int ?? 0) > 0, let data = try? JSONSerialization.data(withJSONObject: t) else { return nil }
            return String(data: data, encoding: .utf8)
        }
        Heartbeat.shared.start()
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        return true
    }

    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.overrideUserInterfaceStyle = Flavor.isSiteApp ? .unspecified : .dark // Instagram follows the phone
        window.backgroundColor = Look.bg
        let browser = BrowserViewController()
        window.rootViewController = browser
        window.makeKeyAndVisible()
        self.window = window
        openLinks(connectionOptions.urlContexts)
        #if DEBUG
        // The UI tests (ios/BrowserUITests) start the app with a link, as another app would.
        if let i = ProcessInfo.processInfo.arguments.firstIndex(of: "-openAddress"), i + 1 < ProcessInfo.processInfo.arguments.count,
           let url = URL(string: ProcessInfo.processInfo.arguments[i + 1]) { browser.open(external: url) }
        #endif
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        openLinks(URLContexts)
    }

    /// A link handed over by another app (cebrowser://open?url=<address>, or the address itself once Browser is the default) opens in a new tab.
    private func openLinks(_ contexts: Set<UIOpenURLContext>) {
        guard let browser = window?.rootViewController as? BrowserViewController else { return }
        for context in contexts {
            if let url = Self.address(handed: context.url) { browser.open(external: url) }
        }
    }

    /// The web address in a link from another app, or nil.
    static func address(handed link: URL) -> URL? {
        // The YouTube app: a YouTube address handed over (ceyoutube://open?url=, a youtube.com or youtu.be address,
        // YouTube's own youtube:// link) opens in its page; nothing else does.
        if Flavor.isYouTube { return YouTubeApp.address(handed: link) }
        // As the default browser, a link comes as itself.
        if ["http", "https"].contains(link.scheme?.lowercased() ?? "") { return link }
        let parts = URLComponents(url: link, resolvingAgainstBaseURL: false)
        guard let value = parts?.queryItems?.first(where: { $0.name == "url" })?.value, let url = URL(string: value),
              ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return nil }
        return url
    }
}
