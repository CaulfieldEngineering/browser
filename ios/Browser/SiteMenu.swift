import UIKit

// The site app's menu. Tools, accounts and the available update in a system sheet.
final class SiteMenuViewController: UITableViewController {
    struct Actions {
        var hidePick: () -> Void
        var reload: () -> Void
        var pickAccount: (IGAccount) -> Void
        var seenChanged: () -> Void
        var update: (() -> Void)?
        var newer: String?
        var version: String
        /// The YouTube app: the page's share sheet and picture in picture.
        var share: (() -> Void)? = nil
        var pictureInPicture: (() -> Void)? = nil
    }
    private let actions: Actions

    // (Row, below: what a section holds)
    private var sections: [(title: String?, footer: String?, rows: [Row])] = []

    init(_ actions: Actions) {
        self.actions = actions
        super.init(style: .insetGrouped)
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    private enum Row {
        case seen, hide, reload, account, update, share, pip
        #if YOUTUBE_APP
        case sleep // SleepTimer.swift
        #endif
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Menu"
        tableView.backgroundColor = SiteLook.bg
        tableView.separatorColor = SiteLook.line
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "row")
        tableView.rowHeight = UITableView.automaticDimension
        tableView.estimatedRowHeight = 52
        navigationItem.rightBarButtonItem = UIBarButtonItem(barButtonSystemItem: .done, target: self, action: #selector(closeMenu))
        navigationItem.rightBarButtonItem?.tintColor = SiteLook.text
        tableView.tableHeaderView = header()
        build()
    }

    @objc private func closeMenu() { dismiss(animated: true) }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        tableView.tableHeaderView = header()  // the account may have been renamed
        build()
        tableView.reloadData()
    }

    private func build() {
        sections = []
        if actions.newer != nil, actions.update != nil { sections.append((nil, nil, [.update])) }
        // The YouTube app: the video and the page; its account is YouTube's own (signed in on the page).
        #if YOUTUBE_APP
        sections.append((nil, nil, [.sleep]))
        #endif
        if Flavor.isYouTube { sections.append(("Tools", nil, [.pip, .share, .reload])); return }
        #if INSTAGRAM_APP
        sections.append(("Feed", nil, [.seen]))
        #endif
        sections.append(("Tools", nil, [.hide, .reload])); sections.append(("Account", nil, [.account]))
    }
    private func header() -> UIView {
        let v = UIView(frame: CGRect(x: 0, y: 0, width: max(tableView.bounds.width, 320), height: 76))
        v.autoresizingMask = .flexibleWidth
        let name = UILabel(), sub = UILabel()
        name.text = Flavor.isYouTube ? Flavor.name : Accounts.current.name
        name.font = .systemFont(ofSize: 20, weight: .semibold)
        name.textColor = SiteLook.text
        sub.text = "\(Flavor.name) \(actions.version)"
        sub.font = .systemFont(ofSize: 13)
        sub.textColor = SiteLook.muted
        let stack = UIStackView(arrangedSubviews: [name, sub])
        stack.axis = .vertical
        stack.spacing = 2
        stack.translatesAutoresizingMaskIntoConstraints = false
        v.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: v.layoutMarginsGuide.leadingAnchor, constant: 4),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: v.layoutMarginsGuide.trailingAnchor, constant: -4),
            stack.bottomAnchor.constraint(equalTo: v.bottomAnchor, constant: -8),
        ])
        return v
    }

    override func numberOfSections(in tableView: UITableView) -> Int { sections.count }
    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { sections[section].rows.count }
    override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? { sections[section].title }
    override func tableView(_ tableView: UITableView, titleForFooterInSection section: Int) -> String? { sections[section].footer }

    override func tableView(_ tableView: UITableView, willDisplayHeaderView view: UIView, forSection section: Int) {
        (view as? UITableViewHeaderFooterView)?.textLabel?.text = sections[section].title
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "row", for: indexPath)
        cell.backgroundColor = SiteLook.raised
        cell.accessoryView = nil
        cell.accessoryType = .none
        cell.selectionStyle = .default
        var c = UIListContentConfiguration.subtitleCell()
        c.textProperties.color = SiteLook.text
        c.secondaryTextProperties.color = SiteLook.muted
        c.secondaryTextProperties.font = .systemFont(ofSize: 13)
        c.imageProperties.tintColor = SiteLook.muted
        let row = sections[indexPath.section].rows[indexPath.row]
        switch row {
        case .update:
            c.text = "Update to \(actions.newer ?? "")"
            c.textProperties.color = SiteLook.accent
            c.image = UIImage(systemName: "arrow.down.circle")
            c.imageProperties.tintColor = SiteLook.accent
        case .seen:
            c.text = "Skip posts I've seen"
            c.image = UIImage(systemName: "eye.slash")
            let sw = UISwitch()
            sw.isOn = SeenPosts.on
            sw.onTintColor = SiteLook.accent
            sw.accessibilityLabel = "Skip posts I've seen"
            sw.addAction(UIAction { [weak self] a in
                SeenPosts.on = (a.sender as? UISwitch)?.isOn ?? SeenPosts.on
                self?.actions.seenChanged()
            }, for: .valueChanged)
            cell.accessoryView = sw
            cell.selectionStyle = .none
        case .hide:
            c.text = "Hide a picture"
            c.secondaryText = "Then tap a picture"
            c.image = UIImage(systemName: "nosign")
        case .reload:
            c.text = "Reload"
            c.image = UIImage(systemName: "arrow.clockwise")
        case .share:
            c.text = "Share"
            c.image = UIImage(systemName: "square.and.arrow.up")
        case .pip:
            c.text = "Picture in picture"
            c.secondaryText = "The video keeps playing over other apps"
            c.image = UIImage(systemName: "pip.enter")
        #if YOUTUBE_APP
        case .sleep:
            c.text = "Sleep timer"
            c.secondaryText = SleepTimer.shared.summary
            c.image = UIImage(systemName: "moon")
            cell.accessoryType = .disclosureIndicator
        #endif
        case .account:
            c.text = Accounts.current.name
            c.secondaryText = Accounts.all.count > 1 ? "\(Accounts.all.count) accounts on this phone" : "Switch or add an account"
            c.image = UIImage(systemName: "person.crop.circle")
            cell.accessoryType = .disclosureIndicator
        }
        #if INSTAGRAM_APP
        if case .seen = row { // a post seen before is a slim row (ig-fold.js)
            c.text = "Collapse seen posts"
            c.image = UIImage(systemName: "rectangle.compress.vertical")
            cell.accessoryView?.accessibilityLabel = c.text
        }
        #endif
        cell.contentConfiguration = c
        return cell
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        switch sections[indexPath.section].rows[indexPath.row] {
        case .update: dismiss(animated: true) { [actions] in actions.update?() }
        case .hide: dismiss(animated: true) { [actions] in actions.hidePick() }
        case .reload: dismiss(animated: true) { [actions] in actions.reload() }
        case .share: dismiss(animated: true) { [actions] in actions.share?() }
        case .pip: dismiss(animated: true) { [actions] in actions.pictureInPicture?() }
        #if YOUTUBE_APP
        case .sleep: navigationController?.pushViewController(SleepTimerViewController(), animated: true)
        #endif
        case .account:
            let list = AccountsViewController()
            list.onPick = actions.pickAccount
            navigationController?.pushViewController(list, animated: true)
        case .seen: break
        }
    }
}
