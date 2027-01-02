// The YouTube app only (ios/YouTube/Leaving.swift): the page's side of leaving the app while a video plays. Runs in the
// filter's world, in the main frame, before YouTube's scripts.
//   - It tells the app whether a video plays with sound, how it is shown (in the page, full screen, the small window)
//     and when it pauses or plays, with the time. Never which video.
//   - It moves the video when the app asks: to full screen as the app is left (iOS opens the small window from there)
//     and back into the page.
//   - YouTube does not hear of the small window or of a move the app made: its phone player takes the video out of the
//     window, and pauses, as soon as it hears of it.
//   - Full screen closed by hand (the X, the swipe down): a video that was playing plays on.
//   - In the sound-only hour (attempt-lock.js) no video is moved: that hour has no picture anywhere.
(function () {
  'use strict';
  const g = globalThis;
  if (g.__ytLeave || typeof document === 'undefined' || window.top !== window) return;
  const post = (m) => { try { webkit.messageHandlers.ytp.postMessage(m); } catch (e) {} };
  const PIP = 'picture-in-picture';
  const mode = (v) => (v && v.webkitPresentationMode) || 'inline';
  const sounding = (v) => !!v && !v.paused && !v.ended && !v.muted && v.volume > 0;
  const soundOnly = () => !!(document.documentElement && document.documentElement.hasAttribute('data-attempt-lock'));
  const slept = () => !!(g.__ytSleep && g.__ytSleep.asleep); // stopped by the sleep timer (yt-sleep.js): nothing plays it again
  const videos = () => [...document.querySelectorAll('video')];
  const current = () => { const m = document.querySelector('video.html5-main-video'); return sounding(m) ? m : videos().find(sounding) || null; };

  let watched = null;   // the video last seen playing with sound
  let moved = null;     // the video the app moved, until it is back in the page and its events are through
  let left = null;      // the video playing as the app was left
  let inWindow = false; // it reached the small window since the app was left
  let told = '';
  let entered = 0, stoppedAt = 0, tapped = 0; // the app's move to full screen, the last pause, the last tap on the page
  addEventListener('pointerdown', (e) => { if (e.isTrusted) tapped = Date.now(); }, true);

  const tell = () => {
    const v = current(); if (v) watched = v;
    const s = { t: 'state', playing: !!v, mode: mode(watched) };
    const k = JSON.stringify(s); if (k !== told) { told = k; post(s); }
  };
  for (const type of ['play', 'playing', 'pause', 'ended', 'volumechange', 'emptied', 'loadedmetadata']) {
    document.addEventListener(type, (e) => {
      const v = e.target; if (!(v instanceof HTMLVideoElement)) return;
      if (type === 'pause' && v === watched) stoppedAt = Date.now();
      if (v === watched || sounding(v)) {
        if (type === 'pause' || type === 'playing' || type === 'ended') {
          // `cut`: the move to full screen or back has paused it, not a hand, the small window or the sleep timer.
          const cut = type === 'pause' && v === moved && !inWindow && mode(v) !== PIP && !slept() && tapped < entered + 300;
          post({ t: type === 'playing' ? 'play' : type, at: Date.now(), mode: mode(v), cut });
        }
      }
      tell();
    }, true);
  }
  addEventListener('pagehide', () => { told = ''; post({ t: 'state', playing: false, mode: 'inline' }); });
  addEventListener('pageshow', () => { told = ''; tell(); });

  const before = new WeakMap(); // how each video was shown
  const quiet = (e) => { const v = e.target; if (v === moved || mode(v) === PIP) e.stopImmediatePropagation(); };
  for (const type of ['webkitbeginfullscreen', 'webkitendfullscreen', 'enterpictureinpicture', 'leavepictureinpicture']) addEventListener(type, quiet, true);
  addEventListener('webkitpresentationmodechanged', (e) => {
    const v = e.target, m = mode(v); quiet(e);
    const was = before.get(v); before.set(v, m);
    if (was === 'fullscreen' && m === 'inline' && v !== moved && v !== left) closed(v);
    post({ t: 'mode', mode: m, at: Date.now() });
    if (v === left && m === PIP) inWindow = true;
    // (The window's own "back to the page" takes it to the full screen the app was left with. The app waits for that to
    // be over, then asks for the page: asked in the middle of it, WebKit holds on to a full screen that is not there.)
    if (v === moved && m === 'inline') { left = null; setTimeout(() => { if (moved === v && mode(v) === 'inline') moved = null; }, 1000); }
    tell();
  }, true);

  // A pause by one of this world's own scripts (the filter's, the sleep timer's) is meant, and is never answered by playing.
  const held = new WeakMap(), pause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.pause = function () { held.set(this, Date.now()); return pause.call(this); };

  // Into the page. AVKit pauses a video as it leaves full screen, or halfway to it: one that was playing plays on, until
  // it has been in the page for a second. On a slow device full screen is left, and the video paused, only later than that
  // (2.4 s, in the simulator): one such pause in the two seconds after is answered too. Counted in turns of the page, not by the
  // clock: a page that stood still has waited for nothing. A tap on the page since is his, and what he pauses stays paused.
  const playOn = (v, most, done) => {
    const from = Date.now(); let turns = 0, there = 0, late = false;
    const on = () => { if (slept() || held.get(v) >= from - 200 || tapped > from || !v.paused || late) return; late = there > 10; try { v.play().catch(() => {}); } catch (e) {} };
    v.addEventListener('pause', on);
    const t = setInterval(() => {
      turns++; if (there || mode(v) === 'inline') there++;
      if (there > most || turns > 80) { clearInterval(t); v.removeEventListener('pause', on); if (done) done(); }
    }, 100);
    on();
  };
  // Full screen closed by hand. WebKit pauses the video for it: at the X in the same moment, a few milliseconds before the
  // page hears of the page; at the swipe down about a third of a second after. One that played plays on; one paused by
  // hand was paused well before, and stays so. In the sound-only hour nothing is done.
  const closed = (v) => {
    const now = Date.now(), cut = v.paused && !v.ended && v === watched && now - stoppedAt < 150;
    if (soundOnly() || slept() || v.ended || v.muted || (v.paused && !cut)) return post({ t: 'closed', was: 0 });
    let pauses = cut ? 1 : 0, since = cut ? stoppedAt : 0, silence = 0;
    const count = (e) => { if (e.type === 'pause') { pauses++; since = since || Date.now(); } else if (since) { silence += Date.now() - since; since = 0; } };
    for (const type of ['pause', 'playing']) v.addEventListener(type, count);
    playOn(v, 15, () => {
      for (const type of ['pause', 'playing']) v.removeEventListener(type, count);
      post({ t: 'closed', was: 1, pauses, silence, on: v.paused ? 0 : 1 });
    });
  };

  const toPage = (v, wasPlaying) => {
    if ((!v.paused || wasPlaying) && !slept()) playOn(v, 30);
    try { v.webkitSetPresentationMode('inline'); } catch (e) {}
  };

  const api = {
    /** The app is being left by the Home swipe: the playing video goes full screen, for iOS to open the small window. */
    enter() {
      const v = current();
      if (!v) return 'nothing plays';
      if (soundOnly()) return 'sound only';
      if (mode(v) !== 'inline') return api.leaving();
      if (v.offsetWidth < 100 || v.offsetHeight < 60) return 'too small';
      try { if (v.disablePictureInPicture) v.disablePictureInPicture = false; } catch (e) {}
      if (!v.webkitSupportsPresentationMode || !v.webkitSupportsPresentationMode('fullscreen')) return 'unsupported';
      left = moved = v; inWindow = false; entered = Date.now();
      v.webkitSetPresentationMode('fullscreen');
      return 'entered';
    },
    /** The app is being left any other way, or with the video full screen or in its window already. */
    leaving() {
      const v = current(); if (!v) return 'nothing plays';
      if (left === v && moved === v) return 'entered';
      left = v; inWindow = false;
      return mode(v);
    },
    /** The system paused it (the phone was locked): it plays again. In the page when the window does not let it. */
    resume(inPage) {
      const v = left || watched; if (!v || v.ended) return 'none';
      if (slept()) return 'asleep';
      if (!v.paused) return 'playing';
      if (inPage && mode(v) !== 'inline') { moved = v; try { v.webkitSetPresentationMode('inline'); } catch (e) {} }
      try { v.play().catch(() => {}); } catch (e) {}
      return 'asked';
    },
    /** The app is in front again: a video it moved, or that went to the window as it was left, is back in the page.
        `stayed`: it was not left after all, so a pause since the move is the move's. */
    back(stayed) {
      const v = left || moved; left = null;
      // A video that says it plays and stands still, with enough of it loaded: counted for the mini PC, nothing done.
      if (v && !stayed) setTimeout(() => { const at = v.currentTime; setTimeout(() => { if (sounding(v) && !v.seeking && v.readyState > 2 && v.currentTime === at) post({ t: 'still' }); }, 2000); }, 2500);
      const cut = !!stayed && !!v && v === moved && v.paused && !v.ended && stoppedAt >= entered && tapped < stoppedAt;
      if (v && cut && mode(v) === 'inline') { toPage(v, true); return 'inline'; }
      if (!v || mode(v) === 'inline') return 'inline';
      if (v !== moved && !inWindow) return mode(v); // his own full screen, or a window he opened himself
      moved = v; toPage(v, cut);
      return 'moved';
    },
    /** Still in the window after back(). */
    inWindow() { return !!moved && mode(moved) === PIP; },
    second() { const v = left || moved || watched; return v ? Math.floor(v.currentTime || 0) : 0; },
  };
  g.__ytLeave = api;
  tell();
})();
