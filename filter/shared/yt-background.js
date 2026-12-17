// The YouTube app on the iPhone (ios/Browser/YouTube.swift): a video keeps playing when the app is left or the phone is
// locked. Runs in the page's own world (YouTube's scripts must see it), in the main frame, before YouTube's scripts.
//   1. YouTube pauses its player when it hears the page is hidden. Here the page always says it is visible
//      (document.hidden, visibilityState) and the visibilitychange event never reaches YouTube.
//   2. WebKit itself pauses a video with sound when the app leaves the screen. The app asks, just after leaving
//      (YouTubeApp.Background), `__ytBg.resume()`: the video that was playing when the app was left
//      (`__ytBg.leaving()`, as it starts to leave) is played again. Once it plays, or a few seconds on, it is let go,
//      so a pause from the lock screen's controls after that stays a pause. `back()` when the app is in front again.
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

  const WINDOW_MS = 8000;
  let keep = null, until = 0;
  const playing = () => Array.prototype.find.call(document.querySelectorAll('video'), (v) => !v.paused && !v.ended && v.readyState > 1) || null;
  const api = {
    /** The app is about to leave the screen: note the video playing now, if any. */
    leaving() { keep = playing(); until = keep ? Date.now() + WINDOW_MS : 0; return keep ? 'kept' : 'none'; },
    /** Just after the app left: play the noted video again if WebKit paused it; let it go once it plays. */
    resume() {
      if (!keep) return 'none';
      if (Date.now() > until || !keep.isConnected || keep.ended) { keep = null; return 'expired'; }
      if (!keep.paused) { keep = null; return 'playing'; }
      try { const p = keep.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
      return 'asked';
    },
    /** The app is in front again. */
    back() { keep = null; until = 0; return 'back'; },
    /** For the tests: the first video's state and time. */
    state() { const v = document.querySelector('video'); return v ? (v.paused ? 'paused ' : 'playing ') + v.currentTime.toFixed(1) : 'none'; },
  };
  try { Object.defineProperty(window, '__ytBg', { value: Object.freeze(api), configurable: false, enumerable: false, writable: false }); } catch (e) { window.__ytBg = api; }
})();
