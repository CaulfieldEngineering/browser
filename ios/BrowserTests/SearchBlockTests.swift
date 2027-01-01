import XCTest
import WebKit
@testable import Browser

/// Image and video search are off, always; normal web search still works.
@MainActor
final class SearchBlockTests: XCTestCase {
    private func blocked(_ address: String) -> Bool {
        let url = URL(string: address)!
        return Policy.decide(request: URLRequest(url: url), isMainFrame: true) == .block(title: SearchBlock.title, reason: SearchBlock.reason)
    }

    func testEveryImageAndVideoVerticalIsBlocked() {
        let verticals = [
            // Google, any country domain
            "https://www.google.com/search?q=cats&tbm=isch",
            "https://www.google.co.uk/search?q=cats&tbm=isch&safe=active",
            "https://www.google.com/search?q=cats&tbm=vid",
            "https://www.google.com/search?q=cats&udm=2",
            "https://www.google.de/search?udm=7&q=cats",
            "https://www.google.com/search?tbs=sbi:AMhZZiv&q=x",
            "https://images.google.com/",
            "https://images.google.fr/imghp",
            "https://www.google.com/imghp?hl=en",
            "https://lens.google.com/uploadbyurl?url=x",
            "https://www.google.com/searchbyimage?image_url=x",
            // DuckDuckGo
            "https://duckduckgo.com/?q=cats&ia=images",
            "https://duckduckgo.com/?q=cats&iax=images&ia=images&kp=1",
            "https://duckduckgo.com/?q=cats&ia=videos",
            "https://duckduckgo.com/?q=cats&iax=videos",
            "https://duckduckgo.com/?q=cats&iar=images&kp=1",
            "https://duckduckgo.com/?q=cats&iar=videos",
            "https://duckduckgo.com/i.js?q=cats&o=json",
            "https://duckduckgo.com/v.js?q=cats",
            // Bing
            "https://www.bing.com/images/search?q=cats",
            "https://www.bing.com/images?q=cats",
            "https://www.bing.com/videos/search?q=cats",
            // Yahoo, Yandex, Ecosia, Brave, Startpage, Qwant, Mojeek, AOL, Baidu
            "https://images.search.yahoo.com/search/images?p=cats",
            "https://video.search.yahoo.com/search/video?p=cats",
            "https://search.yahoo.com/search/images?p=cats",
            "https://yandex.com/images/search?text=cats",
            "https://yandex.ru/video/search?text=cats",
            "https://www.ecosia.org/images?q=cats",
            "https://www.ecosia.org/videos?q=cats",
            "https://search.brave.com/images?q=cats",
            "https://search.brave.com/videos?q=cats",
            "https://www.startpage.com/sp/search?query=cats&cat=images",
            "https://www.startpage.com/do/search?query=cats&cat=video",
            "https://www.qwant.com/?q=cats&t=images",
            "https://www.qwant.com/?q=cats&t=videos",
            "https://www.mojeek.com/search?q=cats&fmt=images",
            "https://search.aol.com/aol/image?q=cats",
            "https://image.baidu.com/search/index?word=cats",
            // Pinterest search and reverse image search sites
            "https://www.pinterest.com/search/pins/?q=cats",
            "https://pinterest.co.uk/search/pins/?q=cats",
            "https://tineye.com/",
            "https://www.tineye.com/search?url=x",
            "https://pimeyes.com/en",
            "https://facecheck.id/",
            "http://www.google.com/search?q=cats&tbm=isch",
            // the tab named after # instead of ?
            "https://www.google.com/#q=cats&tbm=isch",
            "https://www.google.com/search?q=cats#udm=2",
            "https://www.google.com/webhp?safe=active#tbm=isch&q=cats",
            "https://duckduckgo.com/?q=cats&kp=1#iax=images",
        ]
        for address in verticals { XCTAssertTrue(blocked(address), "should be blocked: \(address)") }
    }

    // Engines where SafeSearch cannot be forced (Yahoo, Yandex, Ecosia, Startpage, Qwant) are closed:
    // SafeSearchTests.
    func testNormalSearchAndBrowsingStillWork() {
        let allowed = [
            "https://duckduckgo.com/?q=cats&kp=1",
            "https://duckduckgo.com/?q=cats&ia=web",
            "https://duckduckgo.com/",
            "https://www.google.com/search?q=cats",
            "https://www.google.com/search?q=cats&udm=14",
            "https://www.google.com/",
            "https://www.bing.com/search?q=cats",
            "https://search.brave.com/search?q=cats",
            "https://www.pinterest.com/",
            "https://en.wikipedia.org/wiki/Image",
            "https://example.com/images/search",
            "https://maps.google.com/",
            "https://mail.google.com/mail/u/0/",
            "https://github.com/search?q=images",
            // Google's home with its search box opened (the address takes #sbfbu=1&pi=)
            "https://www.google.com/?safe=active#sbfbu=1&pi=",
        ]
        for address in allowed {
            XCTAssertEqual(Policy.decide(request: URLRequest(url: URL(string: address)!), isMainFrame: true), .allow, "should load: \(address)")
        }
        // The browser's own search goes to DuckDuckGo web results.
        XCTAssertFalse(SearchBlock.isMediaSearch(Search.searchURL(for: "mountain pictures")!))
    }

    func testSuggestiveSearchesAreOffAndOrdinaryOnesAreNot() {
        let off = [
            "https://duckduckgo.com/?q=bikini&kp=1",
            "https://duckduckgo.com/?q=sexy&ia=web",
            "https://www.google.com/search?q=hot+female+photos",
            "https://www.bing.com/search?q=latex%20outfit",
            "https://shop.example/search?keyword=lingerie",
            "https://stock.example/search/images?k=hot+girls",
            "https://gallery.example/search/collections/femdom",
            "https://viewer.example/r/latexclothing",
            "https://viewer.example/r/chastitytraining",
            "https://viewer.example/reddit-user/someone",
            "https://www.youtube.com/results?search_query=swimsuit+haul",
        ]
        for address in off {
            XCTAssertEqual(Policy.decide(request: URLRequest(url: URL(string: address)!), isMainFrame: true),
                           .block(title: SearchBlock.termTitle, reason: SearchBlock.termReason), "should be blocked: \(address)")
        }
        let on = [
            "https://duckduckgo.com/?q=LaTeX+tutorial&kp=1",
            "https://duckduckgo.com/?q=fuzz+pedal+schematic&kp=1",
            "https://www.google.com/search?q=hot+glue+gun",
            "https://www.google.com/search?q=essex+wire+stripper",
            "https://www.youtube.com/results?search_query=join+two+boards",
            "https://shop.example/r/diypedals",
            "https://en.wikipedia.org/wiki/Bikini_Atoll",
        ]
        for address in on { XCTAssertFalse(SearchBlock.isSuggestiveSearch(URL(string: address)!), "should load: \(address)") }
    }

    func testSubframesAreBlockedToo() {
        let url = URL(string: "https://www.bing.com/images/search?q=cats")!
        XCTAssertNotEqual(Policy.decide(request: URLRequest(url: url), isMainFrame: false), .allow)
    }

    func testContentRulesCompile() async {
        let rule: WKContentRuleList? = await withCheckedContinuation { done in SearchBlock.prepare { done.resume(returning: $0) } }
        XCTAssertNotNil(rule, "the image-result request rules compile")
    }

    /// Through the app's own web view and navigation delegate: the image search never loads.
    func testAnImageSearchNavigationIsStoppedInTheApp() async throws {
        let browser = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }.compactMap { $0.rootViewController as? BrowserViewController }.first)
        let web = browser.makeWebView()
        web.frame = CGRect(x: 0, y: 0, width: 390, height: 700)
        browser.view.addSubview(web)
        defer { web.removeFromSuperview() }
        web.load(URLRequest(url: URL(string: "https://www.google.com/search?q=cats&tbm=isch")!))
        // Eight seconds is ample for Google to load in CI if it were allowed. web.url and isLoading can keep a
        // cancelled request for a while; the document is what counts.
        for _ in 0..<16 {
            try await Task.sleep(nanoseconds: 500_000_000)
            let location = try? await web.evaluateJavaScript("location.href") as? String
            XCTAssertFalse(location?.contains("tbm=isch") ?? false, "the image search page loaded")
            if location?.contains("tbm=isch") ?? false { return }
        }
    }

    /// The widened theme (Joe, 2026-12-17: "'chastity', 'femdom', 'domme' etc are big big themes"), and the ordinary words that stay.
    func testTheWidenedThemeAndTheOrdinaryWords() {
        for t in ["chastity cage", "#chastitycage", "findomme", "pay pig", "cuckold", "hotwife", "sissification", "forced fem", "pegging",
                  "foot worship", "feet pics", "tease and denial", "teaseanddenial", "orgasm denial", "female led relationship", "flr", "sph", "facesitting", "domina"] {
            XCTAssertTrue(SearchBlock.isSuggestiveText(t), t)
        }
        for t in ["domain name for sale", "dominant chord", "Dominic", "Dominican Republic", "edging the lawn", "foot pedal", "six feet of snow",
                  "strap on your helmet", "key holder for the wall", "sissy bar", "denial of service", "pegboard", "cuckoo clock", "footnote style"] {
            XCTAssertFalse(SearchBlock.isSuggestiveText(t), t)
        }
    }

    /// The ways one word is written another way: a sign or number for a letter, letters apart, an accent, another
    /// alphabet's look-alike, a letter held down, a slip onto the next key, two letters the wrong way round.
    static func written(_ w: String) -> [String] {
        let c = w.map(String.init), mid = c.count / 2
        func with(_ i: Int, _ t: String) -> String { (c[..<i] + [t] + c[(i + 1)...]).joined() }
        var out = [c.joined(separator: " "), c.joined(separator: "."), with(mid, c[mid] + c[mid] + c[mid] + c[mid]), "#" + w, w + "tv"]
        for (from, to) in [("a", "4"), ("e", "3"), ("i", "1"), ("o", "0"), ("a", "а"), ("e", "е"), ("o", "о"), ("i", "í"), ("a", "á")] {
            if let i = c.firstIndex(of: from) { out.append(with(i, to)) }
        }
        let keys = ["qwertyuiop", "asdfghjkl", "zxcvbnm"].map { $0.map(String.init) }
        for row in keys { if let x = row.firstIndex(of: c[mid]) { out.append(with(mid, row[x == 0 ? 1 : x - 1])) } }
        if c[mid] != c[mid - 1] { out.append((c[..<(mid - 1)] + [c[mid], c[mid - 1]] + c[(mid + 1)...]).joined()) }
        return out
    }

    /// Written another way it is the same search. The words are the app's own: none is spelled out here, and a failure
    /// names only its place. Ordinary words stay ordinary.
    func testTheSameWordsWrittenAnotherWay() {
        let words = SearchBlock.slipTargets.filter { $0.count >= 7 && $0.allSatisfy { ("a"..."z").contains($0) } }.sorted()
        XCTAssertGreaterThan(words.count, 20)
        for (n, w) in words.enumerated() {
            for (k, t) in Self.written(w).enumerated() { XCTAssertTrue(SearchBlock.isSuggestiveText(t), "word \(n), way \(k)") }
        }
        for t in ["LaTeX tutorial", "biking trails", "sleep meditation", "asmr rain sounds", "trance music", "wire stripper", "808 kick", "mp3 player", "maker faire", "later", "things to do",
                  "guitar pedals", "pool cue tips", "how to solder a jack", "Гитара", "ギター"] {
            XCTAssertFalse(SearchBlock.isSuggestiveText(t), t)
        }
    }
}
