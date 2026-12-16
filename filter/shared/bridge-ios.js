// The Instagram filter's bridge on the iPhone (ios/Browser/Filter/InstagramFilter.swift). Runs in the "igfilter" content
// world, before ig-filter.js. Each call asks the app, which judges the image on the phone and answers the scores, or
// {_error: reason} when it could not judge it (loading, unreadable, timeout, host).
(function () {
  if (globalThis.IGFilterBridge || !(globalThis.webkit && webkit.messageHandlers && webkit.messageHandlers.igf)) return;
  const ask = (msg) => webkit.messageHandlers.igf.postMessage(msg).then((s) => s || { _error: 'none' }, () => ({ _error: 'bridge' }));
  globalThis.IGFilterBridge = {
    classifyUrl: (url) => ask({ op: 'url', url: String(url) }),
    classifyData: (data) => ask({ op: 'data', data: String(data) }),
    // Any picture on any other page (web-guard.js): fetched by the app as the page would (its cookies, the page as
    // the referrer), judged on the phone. Only the address goes to the app, never anywhere else.
    classifyWeb: (url, page) => ask({ op: 'web', url: String(url), page: String(page || '') }),
    // The page is plainly adult (web-guard.js): the app puts its calm "not shown" page over it. The reason is a word.
    blockPage: (why) => { webkit.messageHandlers.igf.postMessage({ op: 'block', why: String(why).slice(0, 20) }).catch(() => {}); },
    classifyRect: (r) => ask({ op: 'rect', rect: { x: +r.x, y: +r.y, width: +r.width, height: +r.height } }),
    stat: (name) => { webkit.messageHandlers.igf.postMessage({ op: 'stat', name: String(name).slice(0, 40) }).catch(() => {}); },
    // Picture identities go to the local bridge only. It retains session hashes and sends numeric totals.
    drawn: (urls) => { webkit.messageHandlers.igf.postMessage({ op: 'drawn', urls: urls.slice(0, 100) }).catch(() => {}); },
    // A jump of the page, in numbers only (ig-filter.js, watchJump), for the mini PC.
    diag: (name, numbers) => { webkit.messageHandlers.igf.postMessage({ op: 'diag', name: String(name).slice(0, 10), data: JSON.stringify(numbers).slice(0, 1500) }).catch(() => {}); },
    // The sites whose own filter runs in this app (web-guard.js leaves them to it where they are the page itself).
    ownSites: () => ['instagram.com', 'facebook.com', 'messenger.com', 'reddit.com'],
    warm: () => { webkit.messageHandlers.igf.postMessage({ op: 'warm' }).catch(() => {}); },
    // How many pictures the judge takes at a time on this phone (its lanes), so the page keeps that many in flight.
    width: () => webkit.messageHandlers.igf.postMessage({ op: 'width' }).then((n) => (n > 0 ? n : 1), () => 1),
    // Hidden by hand: a record (ids, scores, rules; never the picture) kept on the phone and sent with the feed.
    report: (record) => { webkit.messageHandlers.igf.postMessage({ op: 'report', record: JSON.stringify(record).slice(0, 4000) }).catch(() => {}); },
    // "Skip posts I've seen" (ig-seen.js): the menu's switch, on unless turned off.
    seenOn: () => webkit.messageHandlers.igf.postMessage({ op: 'seen' }).then((on) => on !== false, () => true),
    byHand: () => webkit.messageHandlers.igf.postMessage({ op: 'byhand' }).then((ids) => (Array.isArray(ids) ? ids : []), () => []),
  };
})();
