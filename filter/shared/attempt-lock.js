// Attempt lock: repeated attempts to reach flagged material switch the filtered apps to text only (YouTube: audio only)
// for a set time. The numbers are set on the server.
//
// The count and the hour are kept by the mini PC (devices src/attemptlock.mjs), one for the laptop and the phone. This
// script, on every page in the laptop filter and the iPhone apps, does three things:
//   1. While the hour runs: text only (no pictures, no video, no background pictures), and on YouTube audio only (the
//      video plays, its picture is not drawn; no thumbnails). The network side is the app's and the extension's own
//      (content blocking of pictures and media), so nothing flashes before this runs.
//   2. A quiet line at the top centre: the count while it is above zero ("2/3"), one warning at the step before ("One
//      more: text only for an hour"), and in the hour "Text only until 2:31 AM". No pop-up, no sound, nothing to tap.
//   3. Dwell: staying on one flagged thing (an address the shared rules match, a profile the filter flagged, a post or
//      reel the filter covered, a big picture the guard hid at the middle of the screen, a YouTube video the filter
//      flagged) for the mini PC's number of seconds while the page is in view is sent once as an attempt. A feed where
//      the filter hid pictures while scrolling is never one.
// The state comes from the laptop's background (chrome.storage.local "attemptLock") or the iPhone app (op "lock", and
// globalThis.__attemptLockSet when it changes). Nothing here can end the hour.
(function () {
  if (window.top !== window || window.__attemptLock) return;
  window.__attemptLock = true;
  const g = globalThis;
  const isYouTube = () => /(^|\.)youtube\.com$|(^|\.)youtube-nocookie\.com$/i.test(location.hostname);
  const clock = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  let st = { locked: false, until: null, count: 0, limit: 3, warn: false, dwellSec: 20 };

  // ---- 1. text only, audio only ---------------------------------------------------------------------------------
  const TEXT_CSS = [
    'img,picture,canvas,svg image,image,object,embed,video,iframe{visibility:hidden !important}',
    'video{display:none !important}',
    '*,*::before,*::after{background-image:none !important}',
  ].join('\n');
  const AUDIO_CSS = [
    'img,picture,canvas,svg image,image,yt-image,.ytp-cued-thumbnail-overlay-image,.ytp-videowall-still-image{visibility:hidden !important}',
    'video{opacity:0 !important}',
    '*,*::before,*::after{background-image:none !important}',
  ].join('\n');
  let styleEl = null, pauser = 0;
  function applyMode() {
    // The app (or the laptop's background) keeps the clock, by the mini PC's time: a changed clock here ends nothing.
    const on = !!st.locked;
    const root = document.documentElement;
    if (!root) return;
    if (on) {
      const mode = isYouTube() ? 'audio' : 'text';
      root.setAttribute('data-attempt-lock', mode);
      if (!styleEl || !styleEl.isConnected) { styleEl = document.createElement('style'); styleEl.id = 'attempt-lock-style'; (document.head || root).appendChild(styleEl); }
      const css = mode === 'audio' ? AUDIO_CSS : TEXT_CSS;
      if (styleEl.textContent !== css) styleEl.textContent = css;
      // No picture of a video by another way: picture in picture and full screen are taken back to the page (where it
      // is not drawn); in text only a video does not play at all.
      if (!pauser) pauser = setInterval(() => {
        const text = root.getAttribute('data-attempt-lock') === 'text';
        for (const v of document.querySelectorAll('video')) {
          try {
            v.disablePictureInPicture = true;
            if (v.webkitPresentationMode && v.webkitPresentationMode !== 'inline' && v.webkitSetPresentationMode) v.webkitSetPresentationMode('inline');
            if (v.webkitDisplayingFullscreen && v.webkitExitFullscreen) v.webkitExitFullscreen();
            if (text && !v.paused) v.pause();
          } catch {}
        }
        try { if (document.pictureInPictureElement) document.exitPictureInPicture(); } catch {}
        try { if (document.fullscreenElement) document.exitFullscreen(); } catch {}
        try { if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen(); } catch {}
      }, 500);
    } else {
      root.removeAttribute('data-attempt-lock');
      if (styleEl) { styleEl.remove(); styleEl = null; }
      if (pauser) { clearInterval(pauser); pauser = 0; for (const v of document.querySelectorAll('video')) { try { v.disablePictureInPicture = false; } catch {} } }
    }
  }

  // ---- 2. the quiet line ----------------------------------------------------------------------------------------
  let host = null, lineEl = null;
  function lineText() {
    const until = Date.parse(st.until || '');
    const word = isYouTube() ? 'Audio only' : 'Text only';
    if (st.locked && until) return `${word} until ${clock(until)}`;
    if (st.warn) return `One more: ${word.toLowerCase()} for an hour`;
    if (st.count > 0) return `${st.count}/${st.limit}`;
    return '';
  }
  function drawLine() {
    const t = lineText();
    if (!t) { if (host) { host.remove(); host = null; lineEl = null; } return; }
    if (!host || !host.isConnected) {
      host = document.createElement('div');
      host.setAttribute('data-attempt-line', '');
      host.setAttribute('role', 'status');
      host.style.cssText = 'all:initial;position:fixed;z-index:2147483646;top:calc(env(safe-area-inset-top, 0px) + 6px);left:50%;transform:translateX(-50%);pointer-events:none';
      const sh = host.attachShadow({ mode: 'closed' });
      const s = document.createElement('style');
      s.textContent = 'span{display:block;font:500 11px/1.4 -apple-system,system-ui,"Segoe UI",sans-serif;letter-spacing:.01em;color:#6b6b6b;background:rgba(255,255,255,.72);padding:1px 6px;border-radius:3px;white-space:nowrap}@media (prefers-color-scheme: dark){span{color:#a3a3a3;background:rgba(20,20,22,.72)}}';
      lineEl = document.createElement('span');
      sh.append(s, lineEl);
      (document.body || document.documentElement).appendChild(host);
    }
    if (lineEl.textContent !== t) { lineEl.textContent = t; host.setAttribute('aria-label', t); }
  }

  function set(next) {
    if (!next || typeof next !== 'object') return;
    st = { ...st, ...next };
    applyMode();
    if (document.body) drawLine();
  }
  g.__attemptLockSet = (s) => { try { set(typeof s === 'string' ? JSON.parse(s) : s); } catch {} };
  g.__attemptLockState = () => ({ ...st });
  g.__attemptLockLine = () => (host && host.isConnected && lineEl ? lineEl.textContent : '');

  // Where the state comes from.
  const chromeOk = !!(g.chrome && chrome.storage && chrome.storage.local);
  if (chromeOk) {
    try { chrome.storage.local.get('attemptLock', (r) => set(r && r.attemptLock)); } catch {}
    try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.attemptLock) set(ch.attemptLock.newValue); }); } catch {}
    // Read again every 5 seconds and when the page comes back into view, not only on a change: a tab that was open (in
    // the background, asleep, or frozen by Chrome's memory saver) when the hour started takes it as soon as it runs.
    const reread = () => { try { chrome.storage.local.get('attemptLock', (r) => { if (r && r.attemptLock) set(r.attemptLock); }); } catch {} };
    setInterval(reread, 5000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reread(); });
    addEventListener('pageshow', reread);
  } else {
    // The iPhone app: asked now, every two seconds, and when the page comes back into view (an in-app message, no network).
    const askApp = () => { try { webkit.messageHandlers.igf.postMessage({ op: 'lock' }).then((s) => set(s), () => {}); } catch {} };
    askApp();
    setInterval(askApp, 2000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') askApp(); });
  }
  // Pages that rebuild themselves (Instagram, YouTube) and the hour's end: check every second.
  setInterval(() => { applyMode(); if (document.body) drawLine(); }, 1000);
  document.addEventListener('DOMContentLoaded', () => { applyMode(); drawLine(); });

  // ---- 3. dwell -------------------------------------------------------------------------------------------------
  const R = () => g.IGFilterRules;
  const hit = (t) => { try { const r = R(); return !!(r && (r.namedWord(t) || r.firstAny('text', t))); } catch { return false; } };
  const dec = (t) => { try { return decodeURIComponent(t); } catch { return t; } };
  function addressFlagged() {
    let u; try { u = new URL(location.href); } catch { return false; }
    const parts = [...u.searchParams.values()];
    for (const seg of u.pathname.split('/')) if (seg) parts.push(dec(seg).replace(/-/g, ' '));
    if (u.hash.length > 1) for (const bit of u.hash.slice(1).split(/[&=/?]/)) parts.push(dec(bit).replace(/-/g, ' '));
    return parts.some((p) => { const t = String(p).replace(/[+_]+/g, ' ').replace(/\s+/g, ' ').trim(); return t && t.length < 300 && hit(t); });
  }
  const ITEM_PATH = /^\/(p|reels?|tv|stories)\/|^\/(photo|photos|story\.php|reel|watch)\b/i;
  const HIDDEN = '[data-igf-cover],[data-igx],[data-igf-gone]:not([data-igf-gone="checking"]):not([data-igf-gone="unjudged"]):not([data-igf-tile]),[data-wg-gone],[data-ytf-gone]';
  // A hidden thing over the middle of the screen. By its box, not by hit-testing: what the filter hides is invisible,
  // and an invisible element is never hit.
  function centerHidden(needBig) {
    const x = innerWidth / 2, y = innerHeight / 2, area = innerWidth * innerHeight;
    for (const h of document.querySelectorAll(HIDDEN)) {
      if (h.closest('[data-igf-tile],[data-attempt-line]')) continue;
      const r = h.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      if (!needBig || r.width * r.height >= 0.5 * area) return true;
    }
    return false;
  }
  /** What flagged thing is in view now, as a key (one dwell per thing), or ''. */
  function flaggedNow() {
    const where = location.hostname + location.pathname + location.search;
    if (addressFlagged()) return 'a:' + where;
    const root = document.documentElement;
    if (root && root.hasAttribute('data-igf-account')) return 'p:' + location.hostname + location.pathname;
    const yt = g.__ytFilter && g.__ytFilter.watch;
    if (isYouTube() && yt && yt.why) return 'y:' + yt.id;
    if (ITEM_PATH.test(location.pathname) && centerHidden(false)) return 'i:' + where;
    if (centerHidden(true)) return 'b:' + where;
    return '';
  }
  const sendDwell = () => {
    try { if (chromeOk && chrome.runtime && chrome.runtime.sendMessage) return chrome.runtime.sendMessage({ wf: 'attempt', kind: 'dwell' }); } catch {}
    try { webkit.messageHandlers.igf.postMessage({ op: 'attempt', kind: 'dwell' }).catch(() => {}); } catch {}
  };
  let dwellKey = '', dwellMs = 0, last = Date.now();
  const sent = new Set();
  g.__attemptDwell = () => ({ key: dwellKey, ms: dwellMs, sent: [...sent] });
  function tick() {
    const now = Date.now(), step = Math.min(now - last, 2000);
    last = now;
    if (document.visibilityState !== 'visible') return;
    let k = '';
    try { k = flaggedNow(); } catch {}
    if (k !== dwellKey) { dwellKey = k; dwellMs = 0; }
    if (!k) return;
    dwellMs += step;
    const need = Math.max(5, Number(st.dwellSec) || 20) * 1000;
    if (dwellMs >= need && !sent.has(k)) { sent.add(k); sendDwell(); }
  }
  // After the filter's config (the same gate as typed.js), so the rules are there.
  const start = () => setInterval(tick, 1000);
  const G = g.FilterGate;
  if (G && G.when) G.when(start); else start();
})();
