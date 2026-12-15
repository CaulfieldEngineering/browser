import Foundation

/// The sites and site names this app keeps closed. This repo is public, so they are not in it: the build puts them in
/// the app as site-lists.txt from a private list, and fails without the exact one the commit is pinned to
/// (scripts/site-lists.mjs, ios/site-lists.sha256). An app without its list would be a weaker app, so it does not run.
struct SiteLists: Decodable {
    /// Whole sites, by the list's name in SafeSearch.swift ("host" or "host/path").
    let hosts: [String: [String]]
    /// Site names the page guard looks for, beside its general words (web-guard.js).
    let web: [String: [String]]
    /// Site names that are no search (SearchBlock.swift), beside its general words.
    let searchWords: [String]

    static let shared: SiteLists = {
        guard let url = Bundle.main.url(forResource: "site-lists", withExtension: "txt"),
              let text = try? String(contentsOf: url, encoding: .utf8), let data = Data(base64Encoded: text),
              let lists = try? JSONDecoder().decode(SiteLists.self, from: data) else {
            fatalError("site-lists.txt is missing: run node scripts/site-lists.mjs write before building")
        }
        return lists
    }()

    static func hosts(_ name: String) -> [String] {
        guard let list = shared.hosts[name], !list.isEmpty else { fatalError("site-lists.txt has no \(name)") }
        return list
    }

    /// Hands the page guard its names, in the filter's own content world (a page cannot read them there).
    static let pageScript: String = {
        guard let json = try? JSONEncoder().encode(shared.web), let text = String(data: json, encoding: .utf8) else { fatalError("site-lists.txt: web") }
        return "globalThis.IGFilterSiteNames = \(text);"
    }()
}
