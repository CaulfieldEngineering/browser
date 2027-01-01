import XCTest
@testable import Browser

/// A web page can start an app install only from our own install pages, each by its exact address.
@MainActor
final class InstallLinkTests: XCTestCase {
    private func decide(_ link: String) -> Decision {
        Policy.decide(request: URLRequest(url: URL(string: link)!), isMainFrame: true)
    }

    private func install(_ manifest: String) -> Decision { decide("itms-services://?action=download-manifest&url=" + manifest) }

    func testOurOwnInstallPagesMayInstall() {
        for page in ["browser-install", "hq-install", "blocks-install", "practice-install", "browser-install/instagram", "browser-install/facebook",
                     "browser-install/youtube", "blocks-install/calendar", "blocks-install/calories"] {
            XCTAssertEqual(install("https://caulfieldengineering.github.io/\(page)/manifest.plist"), .openOutside, page)
        }
    }

    func testAnythingNearTheCalendarPageStaysBlocked() {
        let stopped = Decision.block(title: "This link installs an app", reason: "Apps are not installed from here.")
        for manifest in [
            // Another folder, name or depth
            "https://caulfieldengineering.github.io/blocks-install/other/manifest.plist",
            "https://caulfieldengineering.github.io/blocks-install/calendars/manifest.plist",
            "https://caulfieldengineering.github.io/blocks-install/Calendar/manifest.plist",
            "https://caulfieldengineering.github.io/blocks-install/calorie/manifest.plist",
            "https://caulfieldengineering.github.io/blocks-install/calories/x/manifest.plist",
            "https://caulfieldengineering.github.io/browser-install/calories/manifest.plist",
            "https://caulfieldengineering.github.io/browser-install/calendar/manifest.plist",
            "https://caulfieldengineering.github.io/hq-install/calendar/manifest.plist",
            "https://caulfieldengineering.github.io/calendar/manifest.plist",
            "https://caulfieldengineering.github.io/x/blocks-install/calendar/manifest.plist",
            "https://caulfieldengineering.github.io/blocks-install/calendar/x/manifest.plist",
            "https://caulfieldengineering.github.io/blocks-install/calendar/../other/manifest.plist",
            "https://caulfieldengineering.github.io/blocks-install//calendar/manifest.plist",
            "https://caulfieldengineering.github.io/blocks-install/calendar/other.plist",
            "https://caulfieldengineering.github.io/blocks-install/calendar/manifest.plist/",
            "https://caulfieldengineering.github.io/blocks-install/calendar%252Fmanifest.plist",
            // A query, a fragment, a second address in the link
            "https://caulfieldengineering.github.io/blocks-install/calendar/manifest.plist?x=1",
            "https://caulfieldengineering.github.io/blocks-install/calendar/manifest.plist%3Fx%3D1",
            "https://caulfieldengineering.github.io/blocks-install/calendar/manifest.plist%23x",
            "https://caulfieldengineering.github.io/blocks-install/calendar/manifest.plist&url=https://example.com/manifest.plist",
            // Another host, port, user or scheme
            "https://example.com/blocks-install/calendar/manifest.plist",
            "https://caulfieldengineering.github.io.example.com/blocks-install/calendar/manifest.plist",
            "https://www.caulfieldengineering.github.io/blocks-install/calendar/manifest.plist",
            "https://caulfieldengineering.github.io:8443/blocks-install/calendar/manifest.plist",
            "https://caulfieldengineering.github.io%40example.com/blocks-install/calendar/manifest.plist",
            "http://caulfieldengineering.github.io/blocks-install/calendar/manifest.plist",
        ] {
            XCTAssertEqual(install(manifest), stopped, manifest)
        }
        XCTAssertEqual(decide("itms-services://?action=other&url=https://caulfieldengineering.github.io/blocks-install/calendar/manifest.plist"), stopped)
        XCTAssertEqual(decide("itms-services://?url=https://caulfieldengineering.github.io/blocks-install/calendar/manifest.plist"), stopped)
    }
}
