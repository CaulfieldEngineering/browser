import Foundation

// What a search is judged by besides SearchBlock's own words: the same terms the YouTube filter judges a title by
// (filter/shared/youtube-filter.js, read from the app, so there is one list), the private list's (SiteLists.swift), and
// the ways words are written that a list does not hold: other alphabets' look-alikes, numbers and signs for letters,
// letters set apart, words run together, and a slip of the keyboard.
struct SearchWords {
    /// youtube-filter.js: `always` and `patterns` whatever else is there; `words` unless one of `notWhen` is there too.
    private let always: NSRegularExpression?, words: NSRegularExpression?, notWhen: NSRegularExpression?
    private let patterns: [NSRegularExpression]
    /// The private list's: a word, or words that count when all of them are there ("one+other").
    private let single: Set<String>, anywhere: [String], closed: [String], together: [[String]], ordinary: Set<String>, names: [String]
    /// The words a slip is measured against, by length.
    private let targets: [Int: [[Character]]]


    init(filterScript source: String, extra: [String], ordinary: [String], context: [String], targets: [String]) {
        let js = source.replacingOccurrences(of: "\r\n", with: "\n")
        func list(_ name: String) -> [String] {
            guard let at = js.range(of: "\n      \(name): ["), let end = js.range(of: "],\n", range: at.upperBound..<js.endIndex) else { return [] }
            return (try? JSONDecoder().decode([String].self, from: Data(("[" + js[at.upperBound..<end.lowerBound] + "]").utf8))) ?? []
        }
        func regex(_ terms: [String]) -> NSRegularExpression? {
            let t = terms.map { $0.split(whereSeparator: { $0 == " " || $0 == "-" }).map { NSRegularExpression.escapedPattern(for: String($0)) }.joined(separator: #"[\s-]?"#) }
            return t.isEmpty ? nil : try? NSRegularExpression(pattern: #"(^|[^\p{L}\p{N}])#?("# + t.joined(separator: "|") + #")(?=$|[^\p{L}\p{N}])"#, options: .caseInsensitive)
        }
        always = regex(list("always"))
        words = regex(list("words"))
        notWhen = regex(list("notWhen") + context)
        patterns = list("patterns").compactMap { try? NSRegularExpression(pattern: $0, options: .caseInsensitive) }
        single = Set(extra.filter { !$0.contains("+") })
        // Scripts written without spaces between words (Japanese, Chinese, Korean): anywhere in the text.
        anywhere = single.filter { $0.unicodeScalars.contains { $0.value >= 0x3040 } }
        closed = single.filter { $0.contains(" ") }.map { $0.replacingOccurrences(of: " ", with: "") }.filter { $0.count >= 7 }
        together = extra.filter { $0.contains("+") }.map { $0.split(separator: "+").map(String.init) }
        self.ordinary = Set(ordinary)
        names = ordinary.filter { $0.contains(" ") }
        self.targets = Dictionary(grouping: Set(targets).filter { $0.count >= 5 && !$0.contains(" ") }.map(Array.init), by: \.count)
    }

    /// Every part of the lists was read (the tests ask; an app without them would be a weaker one).
    var isWhole: Bool { always != nil && words != nil && notWhen != nil && patterns.count > 20 }

    /// `typed`: the words as typed, when `text` is a reading of them (their context counts either way).
    func matches(_ text: String, typed: String = "") -> Bool {
        let all = NSRange(text.startIndex..., in: text)
        func hit(_ r: NSRegularExpression?) -> Bool { r?.firstMatch(in: text, range: all) != nil }
        if hit(always) || patterns.contains(where: { hit($0) }) { return true }
        if hit(words) && !hit(notWhen) && notWhen?.firstMatch(in: typed, range: NSRange(typed.startIndex..., in: typed)) == nil { return true }
        let tokens = Self.tokens(text)
        // An ordinary name that holds a listed word is taken out first; the rest of the text still counts.
        let joined = names.reduce(" " + tokens.joined(separator: " ") + " ") { $0.replacingOccurrences(of: " \($1) ", with: " ") }
        if anywhere.contains(where: { text.contains($0) }) { return true }
        if single.contains(where: { joined.contains(" \($0) ") }) { return true }
        if tokens.contains(where: { t in t.count >= 7 && closed.contains { t.contains($0) } }) { return true }
        return together.contains { parts in
            // Each a word of its own, or all of them in one run-together word.
            parts.allSatisfy { joined.contains(" \($0) ") } || tokens.contains { t in parts.allSatisfy { $0.count >= 3 && t.contains($0.replacingOccurrences(of: " ", with: "")) } }
        }
    }

    /// The app's own: youtube-filter.js as bundled, and the private list.
    static let shared: SearchWords = {
        guard let url = Bundle.main.url(forResource: "youtube-filter", withExtension: "js", subdirectory: "shared"),
              let js = try? String(contentsOf: url, encoding: .utf8) else { fatalError("youtube-filter.js is missing") }
        let made = SearchWords(filterScript: js, extra: SiteLists.shared.searchWords, ordinary: SiteLists.shared.ordinaryWords, context: SiteLists.shared.ordinaryContext, targets: SearchBlock.slipTargets)
        guard made.isWhole else { fatalError("youtube-filter.js: its terms could not be read") }
        return made
    }()

    static func tokens(_ text: String) -> [String] { text.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber }).map(String.init) }

    // MARK: - The ways a text may be read

    /// The text as it may have been meant, besides as typed. The typesetting system's exact spelling is left out.
    func readings(_ typed: String) -> [String] {
        let text = typed.replacingOccurrences(of: "LaTeX", with: "typesetting")
        let plain = Self.plain(text)
        let leet = Self.leet(plain)
        var out = [plain, leet, Self.closed(plain), Self.closed(leet), Self.single(plain, to: "$1"), Self.single(plain, to: "$1$1"), Self.bare(plain)]
        let tokens = Self.tokens(plain)
        let mended = tokens.map { slip($0) ?? $0 }
        if mended != tokens { out.append(mended.joined(separator: " ")) }
        var seen: Set<String> = [text]
        return out.filter { seen.insert($0).inserted }
    }

    /// Width forms, accents and other alphabets' look-alikes as plain letters.
    static func plain(_ text: String) -> String {
        let alike: [Character: Character] = ["а": "a", "в": "b", "е": "e", "ё": "e", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p", "с": "c", "т": "t", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g", "α": "a", "β": "b", "ε": "e", "ι": "i", "κ": "k", "ν": "v", "ο": "o", "ρ": "p", "τ": "t", "υ": "u", "χ": "x", "ı": "i", "ł": "l", "ø": "o"]
        let folded = RecentSearches.fold(text).folding(options: [.diacriticInsensitive, .widthInsensitive, .caseInsensitive], locale: nil).lowercased()
        // Only in a word that mixes alphabets: a word all in one other alphabet is that language's own.
        return folded.split(separator: " ", omittingEmptySubsequences: false).map { word -> String in
            let latin = word.contains { ("a"..."z").contains($0) }
            return latin || word.allSatisfy({ alike[$0] != nil || !$0.isLetter }) ? String(word.map { alike[$0] ?? $0 }) : String(word)
        }.joined(separator: " ")
    }

    /// Numbers and signs for letters, only in a word that has letters ("mp3", "808" and "2026" stay as they are).
    static func leet(_ text: String) -> String {
        text.split(separator: " ", omittingEmptySubsequences: false).map { w in w.contains(where: \.isLetter) ? RecentSearches.leet(String(w)) : String(w) }.joined(separator: " ")
    }

    /// Letters set apart by spaces, dots or dashes ("a b c d", "a.b.c.d") as one word.
    static func closed(_ text: String) -> String {
        var out: [String] = [], run = ""
        for t in tokens(text) {
            if t.count == 1 { run += t } else { if !run.isEmpty { out.append(run); run = "" }; out.append(t) }
        }
        if !run.isEmpty { out.append(run) }
        return out.joined(separator: " ")
    }

    /// A letter held down ("wooord") as one, for three and more.
    static func single(_ text: String, to: String) -> String { text.replacingOccurrences(of: #"(\p{L})\1{2,}"#, with: to, options: .regularExpression) }

    /// Each word without what channel names and plurals add at its end ("somethingtv", "somethings").
    static func bare(_ text: String) -> String {
        tokens(text).map { t in
            for end in ["official", "channel", "videos", "video", "models", "model", "girls", "girl", "clips", "vids", "tube", "world", "tv", "hd", "s"] where t.hasSuffix(end) && t.count >= end.count + 3 { return String(t.dropLast(end.count)) }
            return t
        }.joined(separator: " ")
    }

    private static let keys: [Character: (Double, Double)] = {
        var at: [Character: (Double, Double)] = [:]
        for (y, row) in ["qwertyuiop", "asdfghjkl", "zxcvbnm"].enumerated() {
            for (x, c) in row.enumerated() { at[c] = (Double(x) + [0, 0.5, 1.5][y], Double(y)) }
        }
        return at
    }()
    static func neighbours(_ a: Character, _ b: Character) -> Bool {
        guard let p = keys[a], let q = keys[b] else { return false }
        return abs(p.0 - q.0) <= 1.01 && abs(p.1 - q.1) <= 1
    }

    /// The listed word this one is a slip of: up to two letters each hit one key beside the right one, two letters the
    /// wrong way round, or one letter too few, too many or wrong (six letters and more). Never for an ordinary word.
    func slip(_ word: String) -> String? {
        guard word.count >= 5, word.allSatisfy({ ("a"..."z").contains($0) }), !ordinary.contains(word) else { return nil }
        let w = Array(word)
        for t in targets[w.count] ?? [] where t != w {
            let off = w.indices.filter { w[$0] != t[$0] }
            if off.count <= 2, off.allSatisfy({ Self.neighbours(w[$0], t[$0]) }) { return String(t) }
            if off.count == 1, w.count >= 6 { return String(t) }
            if off.count == 2, off[1] == off[0] + 1, w[off[0]] == t[off[1]], w[off[1]] == t[off[0]] { return String(t) }
        }
        for (d, long, short) in [(1, true, false), (-1, false, true)] where long || short {
            for t in targets[w.count + d] ?? [] where max(t.count, w.count) >= 6 {
                let (a, b) = d == 1 ? (t, w) : (w, t)
                if let i = b.indices.first(where: { a[$0] != b[$0] }) ?? Optional(b.count), Array(a[(i + 1)...]) == Array(b[i...]) { return String(t) }
            }
        }
        return nil
    }
}
