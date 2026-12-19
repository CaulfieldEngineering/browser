# Recent account records

The shared Instagram script records a trusted account-link activation as an ordinary Recent entry. Profile roots, profile tabs and story links use the exact lowercase handle, preserving dots and underscores. Passive rows, automatic navigation, synthetic clicks and external lookalike hosts do not create records. Typed queries remain a separate record type.

The native message is `{op:"account", account, action:"open"|"review", seconds?, posts?, postSeconds?}`. The extension message has `wf:"account"` instead of `op`. The extension background adapter must validate the Instagram sender and persist an account record separately from typed text; it must not reinterpret this as a generic typed query. Its implementation is outside this repository. No extension background change is included here.

The native bridge stores explicit opens locally and sends the existing visit feed with `state:"account-open"` or `"account-review"`. The receiver preserves validated `accountAction` metadata. These context events are ignored by live-flag and inferred page-duration calculations; actual navigation supplies those events. Review context remains available to the existing content reviewer. Devices lists an explicit open immediately and returns `{query:"@handle", account:"handle", at, matched, count}`. Only the existing account content decision supplies `matched`; typed-text verdicts have separate keys.

Active-view observation uses the existing thresholds: 30 seconds on an account, three distinct grid posts opened within a sitting, or 15 seconds on one opened post. A five-minute gap ends a sitting. Only visible, focused time counts, capped at five minutes after interaction. Suspended timer gaps do not count. Crossing a threshold submits one review request per sitting; it does not set a match or renew the search timestamp.

Matched rows occupy a bounded text-only section above measured navigation. Extra rows scroll within that section. The original list's layout mode is preserved, with measured clearance for its final row. Source-backed records also appear when Instagram has no native Recent row. A known account content match is retained at its source timestamp until its existing 24-hour expiry, including during feed failure. Old untyped local flags and display names do not become account verdicts.

Verification uses neutral fixtures: `ig-account-capture.test.mjs`, `ig-recent-layout.test.mjs`, `ig-recent-pin.test.mjs`, and the Instagram simulator tests. `PLAYWRIGHT_FROM` points to a local Playwright installation; `ENGINE=webkit` selects WebKit. The simulator run uses `ios-build.yml` with `instagram_only:true`, which does not publish.

Deployment order is the feed receiver and Devices schema, then the reviewed native app. The extension adapter requires the interface above before cross-device account capture works there. A feature-branch push does not publish the native app. Publication from main is a separate step.
