import UIKit

/// The site menu follows the device appearance, including screens pushed from it.
enum SiteLook {
    static let bg = UIColor.systemGroupedBackground
    static let raised = UIColor.secondarySystemGroupedBackground
    static let text = UIColor.label
    static let muted = UIColor.secondaryLabel
    static let line = UIColor.separator
    static let accent = UIColor { traits in
        traits.userInterfaceStyle == .dark ? Look.accent : UIColor(red: 0.18, green: 0.43, blue: 0.35, alpha: 1)
    }
}
