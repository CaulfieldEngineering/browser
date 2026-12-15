# Feed retention

- Home on the Following feed consumes the tap without a document navigation or scroll. From another route, it opens Following as before. Pull to refresh still requests a reload.
- Returning to the Instagram app leaves the live document, position and draft alone regardless of time away. A cold launch keeps the saved permitted address. Its saved scroll offset is restored only if the new document grows enough within ten seconds, and a user scroll cancels that attempt. The server can return different posts after a cold load; this is not a saved feed cursor.
- A lost or hung page recovers at its current permitted address. Repeated failures show a retry at that address instead of returning to Home or looping. A manual retry rebuilds the web view. Recovery never submits a form again.
- Menu has its own 44-point strip below the website. The sheet and Accounts use system light and dark colors. The two-finger gesture remains available.

## Numeric repeat counts

The heartbeat timing object adds `feed-drawn` and `feed-repeated`. They are cumulative within one app process, across document reloads and time in the background; both start at zero on a cold launch. Subtract successive totals from the same session to measure an interval.

A draw is a visible, loaded feed picture of at least 120 pixels in both dimensions in a newly rendered element, or a changed source in that element. Held, blanked, off-screen pictures and non-feed routes are excluded. Sampling or scrolling back to the same unchanged element is not a new draw. A repeated draw uses an identity already drawn in that session. CDN host and expiring signature differences are ignored by the existing score-cache identity; different crops or sizes can still count separately. These are picture draws, not unique posts or accounts.

The native bridge retains only hashes in memory. Neither addresses, hashes, account names nor pictures are added to the feed lines. Counters never hide or reorder content.

## Validation

Install the browser-test tools into the ignored repository folder, from the repository root:

```sh
npm install --prefix .build/playwright --no-audit --no-fund playwright@1.64.0
node .build/playwright/node_modules/playwright/cli.js install chromium webkit
```

The three Instagram fixture scripts below use that folder by default. `PLAYWRIGHT_FROM` can point to another package file; `ENGINE=webkit` selects WebKit instead of Chromium.

- `filter/test/ig-home.test.mjs`: Home retains a 1,200-pixel scroll offset with zero loads; profile, messages and Favorites still route to Following.
- `filter/test/ig-draws.test.mjs`: visible draws, delayed reveal, repeated sampling, recreated elements, reloads and non-feed routes.
- `filter/test/ig-posting.test.mjs`: gallery, caption, story and DM-photo controls on offline shapes, phone and desktop, light and dark. No upload or publication.
- `ios/InstagramTests`: return after an hour, permitted recovery routes, counter privacy, menu target and layout, light/dark menu and Accounts screenshots.
- Existing surface, content and platform suites remain required. Picture rules and their thresholds are unchanged until a separately validated correction passes all known-bad fixtures.

The [phone checklist](instagram-phone-check.md) is the remaining signed-in posting check.
