// Attempt lock: repeated attempts to reach flagged material switch the filtered apps to text only (YouTube: audio only)
// for a set time. The numbers are set on the server.
//
// The count and the hour are kept by the mini PC (devices src/attemptlock.mjs), one for the laptop and the phone. This
// script, on every page in the laptop filter and the iPhone apps, does three things:
//   1. While the hour runs: text only (no pictures, no video, no background pictures), and on YouTube audio only (the
//      video plays, its picture is not drawn; no thumbnails). The network side is the app's and the extension's own
//      (content blocking of pictures and media), so nothing flashes before this runs.
//   2. A small dot at the bottom left of every page: green at zero, yellow above zero, red when one more starts the hour,
//      black while the hour runs, a hollow grey ring when the count could not be read. Its words show only while the
//      pointer rests on it ("1 of 3", "One more: text only for an hour", "Text only until 2:31 AM").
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
    } else if (!cutOff()) {
      // (A script cut off from the extension knows no state: it must not undo what the new one set.)
      root.removeAttribute('data-attempt-lock');
      if (styleEl) { styleEl.remove(); styleEl = null; }
      if (pauser) { clearInterval(pauser); pauser = 0; for (const v of document.querySelectorAll('video')) { try { v.disablePictureInPicture = false; } catch {} } }
    }
  }

  // ---- 2. the dot ------------------------------------------------------------------------------------------------
  let host = null, dotEl = null, tipEl = null, pointer = null;
  // Where the state comes from: the laptop's extension, or (without it) the iPhone app.
  const chromeOk = !!(g.chrome && chrome.storage && chrome.storage.local);
  // A page script left from before the extension updated is cut off from it: the new one draws the dot, not this one.
  const cutOff = () => { try { return chromeOk && !(chrome.runtime && chrome.runtime.id); } catch { return true; } };
  const STALE = 3 * 60e3;
  /** Whether the count was really read from the server in the last three minutes. The laptop's background keeps when it
   *  last had an answer (`read`), the iPhone app gives its age in seconds (`age`). */
  function fresh() {
    if (typeof st.age === 'number') return st.age >= 0 && st.age * 1000 < STALE;
    const ago = Date.now() - Date.parse(st.read || '');
    return ago > -5000 && ago < STALE;
  }
  /** black: the hour runs (kept when the server is out of reach). none: not read. red: one more starts the hour. */
  function dotState() {
    if (st.locked) return 'black';
    if (!fresh()) return 'none';
    return st.warn ? 'red' : st.count > 0 ? 'yellow' : 'green';
  }
  const KINDS = { search: 'a search', open: 'a page opened', stopped: 'a blocked page', profile: 'a profile page', dwell: 'staying on one page' };
  /** What kind of thing was counted last, and when. Never a name, word or address. */
  function countedText() {
    const c = st.counted, at = c ? Date.parse(c.at || '') : NaN;
    return c && Object.hasOwn(KINDS, c.kind) && at ? `. Counted: ${KINDS[c.kind]} at ${clock(at)}` : '';
  }
  /** The words, shown only while the pointer rests on the dot. */
  function lineText() {
    const until = Date.parse(st.until || '');
    const word = isYouTube() ? 'Audio only' : 'Text only';
    const state = dotState();
    if (state === 'black') return until ? `${word} until ${clock(until)}${countedText()}` : word;
    if (state === 'none') return 'Count not read';
    // The step before: the count is one short, or a run of searches is (then it is one more search).
    if (state === 'red') return `One more${st.count >= st.limit - 1 ? '' : ' search'}: ${word.toLowerCase()} for an hour`;
    return `${st.count} of ${st.limit}`;
  }
  // The dot has a light ring and a dark hairline round it, so each color shows on a light and on a dark page.
  const LINE_CSS = [
    ':host{display:block !important}',
    'i{display:block;box-sizing:border-box;width:10px;height:10px;border-radius:50%;border:1px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.45)}',
    'i.green{background:#2f9e5b}i.yellow{background:#f2c200}i.red{background:#d92d20}i.black{background:#000}',
    'i.none{background:none;border:2px solid #8a8a8a;box-shadow:none}',
    'span{display:none;position:absolute;left:0;bottom:18px;box-sizing:border-box;width:max-content;max-width:calc(100vw - 24px);font:400 12px/16px -apple-system,system-ui,"Segoe UI",sans-serif;padding:4px 8px;border-radius:6px;border:1px solid #c0b59d;color:#1a1a1a;background:#f8f4ea}',
    'span.on{display:block}',
    '@media print{:host{display:none !important}}',
  ].join('\n');
  // Clicks always go through the dot and its words; the pointer is found by its place. No words on the iPhone.
  function showTip() {
    if (!host || !tipEl) return;
    const r = dotEl.getBoundingClientRect();
    const on = !!pointer && pointer.x >= r.left - 5 && pointer.x <= r.right + 5 && pointer.y >= r.top - 5 && pointer.y <= r.bottom + 5;
    tipEl.className = on ? 'on' : '';
  }
  if (chromeOk) {
    addEventListener('pointermove', (e) => { pointer = e.pointerType === 'touch' ? null : { x: e.clientX, y: e.clientY }; showTip(); }, { capture: true, passive: true });
    document.addEventListener('pointerleave', () => { pointer = null; showTip(); });
  }
  function drawLine() {
    if (cutOff()) { if (host) { host.remove(); host = null; } return; }
    // The line an older version left in a tab open since before the update.
    if (chromeOk && !document.getElementById('attempt-line-old') && document.querySelector('[data-attempt-line]:not([data-dot])')) {
      const s = document.createElement('style');
      s.id = 'attempt-line-old';
      s.textContent = '[data-attempt-line]:not([data-dot]){display:none !important}';
      (document.head || document.documentElement).appendChild(s);
    }
    if (!host || !host.isConnected) {
      host = document.createElement('div');
      host.setAttribute('data-attempt-line', '');
      host.setAttribute('data-dot', '');
      host.setAttribute('role', 'img');
      // iPhone: above the sites' own tab bars.
      host.style.cssText = `all:initial;position:fixed;z-index:2147483646;left:10px;bottom:${chromeOk ? '10px' : 'calc(env(safe-area-inset-bottom, 0px) + 60px)'};pointer-events:none`;
      const sh = host.attachShadow({ mode: 'closed' });
      const s = document.createElement('style');
      s.textContent = LINE_CSS;
      dotEl = document.createElement('i');
      tipEl = document.createElement('span');
      sh.append(s, dotEl, tipEl);
      document.documentElement.appendChild(host);
    }
    const state = dotState(), t = lineText();
    if (dotEl.className !== state) { dotEl.className = state; host.setAttribute('data-dot', state); }
    if (tipEl.textContent !== t) { tipEl.textContent = t; host.setAttribute('aria-label', t); }
    showTip();
  }

  function set(next) {
    if (!next || typeof next !== 'object') return;
    st = { ...st, ...next };
    applyMode();
    if (document.body) drawLine();
  }
  g.__attemptLockSet = (s) => { try { set(typeof s === 'string' ? JSON.parse(s) : s); } catch {} };
  g.__attemptLockState = () => ({ ...st });
  g.__attemptLockLine = () => (host && host.isConnected && tipEl ? tipEl.textContent : '');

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
