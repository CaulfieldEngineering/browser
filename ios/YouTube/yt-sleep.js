// The YouTube app only (ios/YouTube/SleepTimer.swift): the page's side of the sleep timer. Runs in the filter's world, in
// the main frame.
//   - A moon beside the player's settings gear, with the time left while a timer runs. A tap opens the app's list.
//   - The end is a time of day, not a count: it is compared with the clock at every step of the playing video, so it
//     holds however late or seldom a timer runs while the phone is locked. The app fades the sound and then stops the
//     video; should the app not answer, the page stops it by itself.
//   - "End of this video": just before the end, so that YouTube's next video does not start.
//   - Once stopped, nothing plays again except by a tap or the lock screen's play.
//   - While a timer runs YouTube is told now and then that someone is there: it asks "Continue watching?" and pauses
//     after a few hours without a touch. Should it ask all the same, it is answered.
(function () {
  'use strict';
  const g = globalThis;
  if (g.__ytSleep || typeof document === 'undefined' || window.top !== window) return;
  const post = (m) => { try { return Promise.resolve(webkit.messageHandlers.yts.postMessage(m)).catch(() => null); } catch (e) { return Promise.resolve(null); } };
  const now = () => Date.now() + (g.__ytSleepShift || 0); // (the tests move the clock)
  const FADE = 5000, ALONE = FADE + 4000, HERE = 60000;

  let end = 0, video = false;      // the timer: a time in ms, or the end of the video
  let fading = 0, asleep = false;  // when the end was told to the app; stopped by the timer
  let tapped = 0, here = 0;

  const on = () => !!end || video;
  const main = () => document.querySelector('video.html5-main-video') || document.querySelector('video');
  const playing = () => [...document.querySelectorAll('video, audio')].filter((v) => !v.paused && !v.ended);
  const ad = () => !!document.querySelector('.ad-showing, .ad-interrupting');
  // A tap on the page, or the lock screen's play, which reaches the page as a user's act. A script the app runs in the page
  // counts as one to WebKit as well, for some seconds: not in that time.
  let ours = 0;
  const byHand = () => Date.now() - tapped < 5000 || (Date.now() - ours > 6000 && !!navigator.userActivation && navigator.userActivation.isActive);
  for (const type of ['click', 'pointerup']) addEventListener(type, (e) => { if (e.isTrusted) tapped = Date.now(); }, true);
  // The small window's and the full screen's own play button tells the page nothing of a user. Nothing else plays the
  // stopped video there: YouTube only starts another one.
  let stopped = null, source = '', stoppedAt = 0;
  const byWindow = (v) => v === stopped && v.currentSrc === source && Date.now() - stoppedAt > 2000 && !!v.webkitPresentationMode && v.webkitPresentationMode !== 'inline';

  const left = (v) => (v && isFinite(v.duration) && v.duration > 0 ? (v.duration - v.currentTime) * 1000 / (v.playbackRate || 1) : Infinity);

  function check() {
    if (!on() || asleep) return;
    const v = main(), plays = playing();
    if (!plays.length) return;
    if (!fading) {
      if (video ? !ad() && v && !v.paused && left(v) <= FADE + 700 : now() >= end) { fading = Date.now(); post({ sleep: 'due' }); }
      else if (Date.now() - here > HERE) { here = Date.now(); document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', bubbles: true })); }
      return;
    }
    // The video's own end is not waited for, and the app is not waited for long.
    if ((video && !ad() && left(v) <= 600) || Date.now() - fading > ALONE) api.stop();
  }

  const api = {
    /** The app's word: {end, video}; neither is off. */
    set(s) {
      end = Number(s && s.end) || 0; video = !!(s && s.video); fading = 0;
      if (on()) asleep = false;
      draw(); check();
      return on();
    },
    /** The end: everything that plays is paused and stays so. */
    stop() {
      const any = playing();
      stopped = any[0] || null; source = stopped ? stopped.currentSrc : ''; stoppedAt = Date.now();
      end = 0; video = false; fading = 0; asleep = true; tapped = 0; ours = Date.now();
      for (const v of any) { try { v.pause(); } catch (e) {} }
      post({ sleep: 'stopped' });
      draw();
      return any.length;
    },
    /** The app is about to run a script of its own. */
    ours() { ours = Date.now(); },
    get asleep() { return asleep; },
    get on() { return on(); },
    plays() { return playing().length > 0; },
  };
  g.__ytSleep = api;

  for (const type of ['play', 'playing']) document.addEventListener(type, (e) => {
    const v = e.target; if (!(v instanceof HTMLMediaElement)) return;
    if (asleep) {
      if (byHand() || byWindow(v)) { asleep = false; post({ sleep: 'awake' }); } else { try { v.pause(); } catch (x) {} return; }
    }
    // Its time went by while the video was paused: that timer is over.
    if (type === 'play' && end && !fading && now() >= end) { end = 0; post({ sleep: 'over' }); draw(); }
  }, true);
  document.addEventListener('ended', (e) => { if (video && !ad() && e.target === main()) api.stop(); }, true);
  document.addEventListener('timeupdate', check, true);
  // YouTube's question, should it come: its own button, and the video goes on.
  document.addEventListener('pause', (e) => {
    if (!on() || fading || byHand()) return;
    const v = e.target;
    for (const ms of [300, 1500]) setTimeout(() => {
      if (!on() || fading || !v.paused || v.ended) return;
      const box = [...document.querySelectorAll('[role="dialog"], dialog, yt-confirm-dialog-renderer, ytm-confirm-dialog-renderer, .dialog-container')].find((d) => /continue watching/i.test(d.textContent || ''));
      if (!box) return;
      const b = [...box.querySelectorAll('button, a[role="button"]')].filter((x) => !/^\s*(no|cancel|close)\b/i.test(x.textContent || '')).pop();
      if (b) b.click();
      setTimeout(() => { if (v.paused && on()) v.play().catch(() => {}); }, 250);
      post({ sleep: 'answered' });
    }, ms);
  }, true);

  // ---- the moon ----
  const NS = 'http://www.w3.org/2000/svg';
  let moon = null, label = null;
  const words = () => {
    if (video) return 'End';
    const m = Math.max(1, Math.ceil((end - now()) / 60000));
    return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '');
  };
  function make() {
    moon = document.createElement('button'); moon.id = 'yts-moon'; moon.type = 'button';
    moon.style.cssText = 'box-sizing:border-box;min-width:44px;height:48px;margin:0;padding:0 10px;border:0;background:none;color:#fff;display:flex;align-items:center;justify-content:center;gap:4px;font:400 13px/16px -apple-system,Roboto,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap;-webkit-tap-highlight-color:transparent';
    const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    s.style.cssText = 'display:block;width:22px;height:22px;flex:none;pointer-events:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round';
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M20 14.2A8.2 8.2 0 0 1 9.8 4a8.2 8.2 0 1 0 10.2 10.2Z'); s.appendChild(p);
    label = document.createElement('span'); label.style.pointerEvents = 'none';
    moon.append(s, label);
    // The player's own controls do not take the tap as one of theirs.
    for (const t of ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup']) moon.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    moon.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); post({ sleep: 'open' }); });
  }
  function draw() {
    const gear = document.querySelector('.player-controls-top .player-settings-icon');
    if (!gear) { if (moon && moon.isConnected) moon.remove(); return; }
    if (!moon) make();
    const row = gear.closest('.player-controls-top');
    let at = gear; while (at.parentElement && at.parentElement !== row) at = at.parentElement;
    if (moon.nextElementSibling !== at || moon.parentElement !== row) row.insertBefore(moon, at);
    const t = on() ? words() : '';
    if (label.textContent !== t) label.textContent = t;
    label.style.display = t ? '' : 'none';
    const a = t ? 'Sleep timer, ' + (video ? 'end of this video' : t + ' left') : 'Sleep timer';
    if (moon.getAttribute('aria-label') !== a) moon.setAttribute('aria-label', a);
  }
  let asked = false;
  new MutationObserver(() => { if (asked) return; asked = true; requestAnimationFrame(() => { asked = false; draw(); }); }).observe(document, { childList: true, subtree: true });
  setInterval(() => { check(); draw(); }, 1000);

  // A page loaded anew while a timer runs, or after it ended.
  post({ sleep: 'state' }).then((s) => { if (!s) return; if (s.asleep) asleep = true; else if (s.end || s.video) api.set(s); });
})();
