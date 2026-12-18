import Foundation
import CryptoKit

// The Browser greets with its start page after time away (the Browser only; the site apps keep their own rules for
// coming back, Flavor.swift and BrowserViewController.cameBack).
//
// - Back in front after `away` or more in the background: a start page tab is shown (an empty tab already open is
//   reused, else a new one). Every other tab stays where it was, in All Tabs.
// - A cold launch (the app was not running): always the start page (BrowserViewController.tabsForLaunch).
//
// Time away is measured with the continuous monotonic clock (CLOCK_MONOTONIC on Darwin keeps counting while the phone
// sleeps and is not moved by changing the date and time), within one boot session. The wall clock is read as well and
// the longer of the two counts, so a clock set forward only brings the start page sooner. No mark, another boot
// session or a monotonic clock that went back: unknown, so the start page.
//
// `away` is one number, `settings.startPage.awayMinutes` in the signed filter config (filter/config), read only from
// a copy whose signature checks; with none, 15 minutes.
enum StartReturn {
    static let defaultAway: TimeInterval = 15 * 60
    static let minutesKey = "startReturnAwayMinutes"
    static let versionKey = "startReturnConfigVersion"
    static let checkedKey = "startReturnConfigChecked"
    private static let leftKey = "startReturnLeft"

    /// How long away brings the start page back.
    static var away: TimeInterval {
        let m = UserDefaults.standard.double(forKey: minutesKey)
        return m > 0 ? m * 60 : defaultAway
    }

    struct Mark: Equatable {
        var boot: String
        var mono: TimeInterval
        var wall: TimeInterval
    }

    /// Seconds since boot, counting sleep; not moved by the date and time settings.
    static func monotonic() -> TimeInterval { TimeInterval(clock_gettime_nsec_np(CLOCK_MONOTONIC)) / 1_000_000_000 }

    /// This boot of the phone (kern.bootsessionuuid; else the boot time).
    static func bootSession() -> String {
        var size = 0
        if sysctlbyname("kern.bootsessionuuid", nil, &size, nil, 0) == 0, size > 0 {
            var buf = [CChar](repeating: 0, count: size)
            if sysctlbyname("kern.bootsessionuuid", &buf, &size, nil, 0) == 0 { return String(cString: buf) }
        }
        var tv = timeval()
        size = MemoryLayout<timeval>.size
        if sysctlbyname("kern.boottime", &tv, &size, nil, 0) == 0 { return "boot-\(tv.tv_sec)" }
        return "unknown"
    }

    static func now() -> Mark { Mark(boot: bootSession(), mono: monotonic(), wall: Date().timeIntervalSince1970) }

    /// The app went to the background.
    static func noteLeft(_ mark: Mark = now(), defaults: UserDefaults = .standard) {
        defaults.set([mark.boot, String(mark.mono), String(mark.wall)], forKey: leftKey)
    }

    static func left(defaults: UserDefaults = .standard) -> Mark? {
        guard let a = defaults.stringArray(forKey: leftKey), a.count == 3, let m = Double(a[1]), let w = Double(a[2]) else { return nil }
        return Mark(boot: a[0], mono: m, wall: w)
    }

    /// Whether coming back now shows the start page.
    static func shouldGreet(left: Mark?, now: Mark, away: TimeInterval) -> Bool {
        guard let left, left.boot == now.boot, left.boot != "unknown", now.mono >= left.mono else { return true }
        return max(now.mono - left.mono, now.wall - left.wall) >= away
    }

    /// The app is coming back to the front: reads and clears the mark (once for each time away).
    static func cameBack(defaults: UserDefaults = .standard, at mark: Mark = now()) -> Bool {
        let was = left(defaults: defaults)
        defaults.removeObject(forKey: leftKey)
        return shouldGreet(left: was, now: mark, away: away)
    }

    // MARK: - The number, from the signed filter config

    /// The filter config's signing key (public half; the same file the laptop's filter reads).
    static let configKey = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEoy/m7UKkCUrFOvn2CCCbEheuf347driakhXBkIxdzEImVx1ixM1UQwnHdq7POBY462RXhE/FxDCTwcZibZtDog=="
    static let configURL = URL(string: "https://raw.githubusercontent.com/CaulfieldEngineering/browser/main/filter/config/filter-config.signed.json")!

    /// A signed config file: its version and its away minutes (nil when it gives none), or nil when the signature or
    /// the shape is wrong.
    static func read(signed data: Data, key: String = configKey) -> (version: Int, minutes: Double?)? {
        guard let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let payload = o["payload"] as? String, let sigText = o["sig"] as? String,
              let keyData = Data(base64Encoded: key), let sigData = Data(base64Encoded: sigText),
              let pub = try? P256.Signing.PublicKey(derRepresentation: keyData),
              let sig = try? P256.Signing.ECDSASignature(rawRepresentation: sigData),
              pub.isValidSignature(sig, for: Data(payload.utf8)),
              let c = try? JSONSerialization.jsonObject(with: Data(payload.utf8)) as? [String: Any],
              c["kind"] as? String == "filter-config", c["schema"] as? Int == 1,
              let version = c["version"] as? Int, version > 0 else { return nil }
        let start = (c["settings"] as? [String: Any])?["startPage"] as? [String: Any]
        let minutes = (start?["awayMinutes"] as? NSNumber)?.doubleValue
        return (version, minutes.flatMap { $0 >= 1 && $0 <= 1440 ? $0 : nil })
    }

    /// Takes a signed file: never an older version than the one taken. True when taken.
    @discardableResult
    static func take(signed data: Data, defaults: UserDefaults = .standard, key: String = configKey) -> Bool {
        guard let r = read(signed: data, key: key), r.version >= defaults.integer(forKey: versionKey) else { return false }
        defaults.set(r.version, forKey: versionKey)
        if let m = r.minutes { defaults.set(m, forKey: minutesKey) } else { defaults.removeObject(forKey: minutesKey) }
        return true
    }

    /// Asks for the signed config, at most every five minutes.
    static func refresh(defaults: UserDefaults = .standard) {
        let last = defaults.double(forKey: checkedKey)
        let t = Date().timeIntervalSince1970
        guard t - last >= 300 || t < last else { return }
        defaults.set(t, forKey: checkedKey)
        var request = URLRequest(url: configURL)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 15
        URLSession.shared.dataTask(with: request) { data, response, _ in
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data else { return }
            DispatchQueue.main.async { take(signed: data, defaults: defaults) }
        }.resume()
    }
}
