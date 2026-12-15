import CryptoKit
import Foundation

/// One app process is one session. No identifiers are persisted or sent with these counters.
final class FeedPictures {
    static let shared = FeedPictures()
    private var seen = Set<String>()
    private(set) var drawn = 0
    private(set) var repeats = 0

    func record(_ addresses: [String]) {
        for address in addresses.prefix(100) {
            guard address.count < 8192, let url = URL(string: address),
                  InstagramFilter.isMediaHost(url) else { continue }
            let key = ScoreCache.key(for: url)
            drawn += 1
            if !seen.insert(key).inserted { repeats += 1 }
        }
    }

    var counts: [String: Int] { ["feed-drawn": drawn, "feed-repeated": repeats] }
}
