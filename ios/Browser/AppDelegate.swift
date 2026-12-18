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
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        openLinks(URLContexts)
    }

    /// A link handed over by another app (cebrowser://open?url=<address>, or the address itself once Browser is the default) opens in a new tab.
    private func openLinks(_ contexts: Set<UIOpenURLContext>) {
        guard let browser = window?.rootViewController as? BrowserViewController else { return }
        for context in contexts {
            // The YouTube app: a YouTube address handed over (ceyoutube://open?url=, a youtube.com or youtu.be address,
            // YouTube's own youtube:// link) opens in its page; nothing else does.
            if Flavor.isYouTube {
                if let url = YouTubeApp.address(handed: context.url) { browser.open(external: url) }
                continue
            }
            // As the default browser, a link comes as itself.
            if ["http", "https"].contains(context.url.scheme?.lowercased() ?? "") {
                browser.open(external: context.url)
                continue
            }
            let parts = URLComponents(url: context.url, resolvingAgainstBaseURL: false)
            guard let value = parts?.queryItems?.first(where: { $0.name == "url" })?.value, let url = URL(string: value),
                  ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { continue }
            browser.open(external: url)
        }
    }
}
