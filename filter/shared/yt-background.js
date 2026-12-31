// The YouTube app on the iPhone (ios/Browser/YouTube.swift): a video keeps playing when the app is left or the phone is
// locked. Runs in the page's own world (YouTube's scripts must see it), in the main frame, before YouTube's scripts.
//   1. YouTube pauses its player when it hears the page is hidden. Here the page always says it is visible
//      (document.hidden, visibilityState) and the visibilitychange event never reaches YouTube.
//   2. WebKit itself pauses a video with sound when the app leaves the screen. The app asks, just after leaving
//      (YouTubeApp.Background), `__ytBg.resume()`: the video that was playing when the app was left
//      (`__ytBg.leaving()`, as it starts to leave) is played again whenever it pauses, until a few seconds after the
//      app is in the background; after that it is let go, so a pause from the lock screen's controls stays a pause.
//      `back()` when the app is in front again.
// Nothing here starts a video that was not playing, and nothing runs on any other site.
(function () {
  'use strict';
  if (window.__ytBg) return;
  const lie = (proto, key, value) => { try { Object.defineProperty(proto, key, { configurable: true, enumerable: true, get: () => value }); } catch (e) {} };
  lie(Document.prototype, 'hidden', false);
  lie(Document.prototype, 'webkitHidden', false);
  lie(Document.prototype, 'visibilityState', 'visible');
  lie(Document.prototype, 'webkitVisibilityState', 'visible');
  const stop = (e) => { e.stopImmediatePropagation(); };
  for (const type of ['visibilitychange', 'webkitvisibilitychange']) {
    window.addEventListener(type, stop, true);
    document.addEventListener(type, stop, true);
  }

  // From the moment the app starts to leave until a few seconds after it is in the background, a pause of the noted
  // video (WebKit's own, as the app goes or the phone locks) is answered by playing it again; after that a pause stays.
  const WINDOW_MS = 8000, AFTER_LEFT_MS = 4000;
  let keep = null, until = 0;
  const onPause = (e) => {
    const v = e.target;
    if (v !== keep || Date.now() > until || v.ended) return;
    try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (err) {}
  };
  const let_go = () => { if (keep) { try { keep.removeEventListener('pause', onPause); } catch (e) {} } keep = null; until = 0; };
  // The video being watched first (YouTube's main player), else any playing one.
  const live = (v) => v && !v.paused && !v.ended && v.readyState > 1;
  const playing = () => {
    const main = document.querySelector('video.html5-main-video');
    return live(main) ? main : Array.prototype.find.call(document.querySelectorAll('video'), live) || null;
  };
  const api = {
    /** The app is about to leave the screen: note the video playing now, if any, and answer WebKit's pause of it. */
    leaving() {
      let_go();
      keep = playing();
      if (!keep) return 'none';
      until = Date.now() + WINDOW_MS;
      keep.addEventListener('pause', onPause);
      return 'kept';
    },
    /** The app is in the background: the noted video plays again if it was paused; a few seconds on it is let go. */
    resume() {
      if (!keep) return 'none';
      if (Date.now() > until || !keep.isConnected || keep.ended) { let_go(); return 'expired'; }
      until = Math.min(until, Date.now() + AFTER_LEFT_MS);
      if (!keep.paused) return 'playing';
      try { const p = keep.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
      return 'asked';
    },
    /** The app is in front again. */
    back() { let_go(); return 'back'; },
    /** For the tests: the first video's state and time. */
    state() { const v = document.querySelector('video'); return v ? (v.paused ? 'paused ' : 'playing ') + v.currentTime.toFixed(1) : 'none'; },
  };
  try { Object.defineProperty(window, '__ytBg', { value: Object.freeze(api), configurable: false, enumerable: false, writable: false }); } catch (e) { window.__ytBg = api; }
})();
