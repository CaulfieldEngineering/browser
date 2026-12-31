import XCTest
@testable import Browser

/// The Browser's ••• menu holds the Browser's own items only. One code base builds several apps; an item, a name or a
/// label of another one does not belong here.
@MainActor
final class MenuTests: XCTestCase {
    private func browser() async throws -> BrowserViewController {
        for _ in 0..<150 {
            let found = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
                .flatMap(\.windows).compactMap { $0.rootViewController as? BrowserViewController }.first
            if let found, found.view.window != nil { return found }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        throw NSError(domain: "MenuTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "the app's window never came"])
    }

    private func flat(_ items: [UIMenuElement]) -> [UIMenuElement] {
        items.flatMap { ($0 as? UIMenu).map { flat($0.children) } ?? [$0] }
    }

    func testTheMenuHoldsOnlyTheBrowsersOwnItems() async throws {
        let vc = try await browser()
        let items = flat(vc.menuItems())
        let titles = items.map(\.title)
        let own = ["Forward", "Reload", "Stop", "New Tab", "Close Tab", "History", "Share"]
        for t in titles {
            XCTAssertTrue(own.contains(t) || t.hasPrefix("Browser ") || t.hasPrefix("Update to "), "not the Browser's own item: \"\(t)\"")
        }
        for t in ["Forward", "New Tab", "Close Tab", "History", "Share"] { XCTAssertTrue(titles.contains(t), "\(t) is in the menu") }
        for item in items {
            let words = [item.title, item.subtitle ?? "", item.accessibilityLabel ?? ""].joined(separator: " ").lowercased()
            XCTAssertFalse(item.title.trimmingCharacters(in: .whitespaces).isEmpty, "an item with no name: \(words)")
            for other in ["instagram", "facebook", "youtube", "reddit", "hide a picture", "filter"] {
                XCTAssertFalse(words.contains(other), "\"\(other)\" in the Browser's menu: \(words)")
            }
        }
    }

    /// The menu opened as a tap opens it, kept as a picture to look at (the run's browser-review artifact).
    func testTheOpenMenuIsKeptAsAPicture() async throws {
        let vc = try await browser()
        let window = try XCTUnwrap(vc.view.window)
        func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
        let more = try XCTUnwrap(all(vc.view).compactMap { $0 as? UIButton }.first { $0.accessibilityLabel == "More" })
        guard #available(iOS 17.4, *) else { throw XCTSkip("needs iOS 17.4 to open a menu from code") }
        more.performPrimaryAction()
        try await Task.sleep(nanoseconds: 2_000_000_000)
        let shot = XCTAttachment(image: UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
            for w in window.windowScene?.windows ?? [window] where !w.isHidden { w.drawHierarchy(in: w.frame, afterScreenUpdates: true) }
        })
        shot.name = "Browser-menu"
        shot.lifetime = .keepAlways
        add(shot)
        more.contextMenuInteraction?.dismissMenu()
        try await Task.sleep(nanoseconds: 700_000_000)
    }
}
