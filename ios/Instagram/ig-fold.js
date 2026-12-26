// Posts on the Following feed that take less room (the Instagram app only, in the filter's content world): a hidden post
// takes one pixel; a post already seen is a slim row, its own header, and a tap opens it in its place.
//
// Hidden.
// The filter leaves a hidden post as a blank its own height, so a run of them was one empty screen after another. On
// the home feed each is folded here to one pixel. It stays blank underneath (data-igx): nothing of it can show.
// What keeps the feed whole, from Instagram's own list code:
//   - The list asks for more posts only when the window scrolls, and learns a post's new size only when it draws again.
//     So after a fold it is asked to draw again, and while less than two screens of posts are left below it is asked for
//     more, all within the limit in ig-app-page.js, which counts every request something here could cause. Past the
//     limit nothing more is folded near the end: blanks keep their height until the person scrolls. Without a way to
//     reach the list nothing is folded at all.
//   - A post below the screen folds at once. One in sight or above waits until the page is still, and what is being
//     read is held where it is.
//   - A folded post put back by the list is folded before it is measured or drawn.
//
// Seen. A post at least half on screen for a second is noted by its id, in this account's own page storage on the phone
// and nowhere else (6000 posts, 30 days). It stays open for the rest of the visit; from the next fresh load it is a row.
// A page loaded again within ten minutes, not by a reload, is the same visit (the app puts it back at the same place).
// Only on the Following feed. A post the filter hides is never noted and never a row. The switch is the app's menu,
// "Collapse seen posts" (IGFilterBridge.seenOn, the events igs-on and igs-off).
(() => {
  if (globalThis.__igFold || !/(^|\.)instagram\.com$/i.test(location.hostname)) return;
  globalThis.__igFold = true;
  const FOLD = 'data-igx-fold', CELL = 'data-igapp-fold', ROW = 'data-igapp-row', HEAD = 'data-igapp-head';
  const ROW_PX = 44, SEEN_MS = 1000, SAME_VISIT = 10 * 60e3, KEY = 'igapp.seen.v1', VISIT = 'igapp.visit.v1', MAX = 6000, DAYS = 30;
  const AHEAD = 2;         // screens of posts wanted below the screen
  const STILL_MS = 140;    // no scroll or touch for this long: the page is still
  const ids = new Set();   // posts folded, by their id
  const at = new WeakMap(); // folded post -> when, to undo one the filter does not hide after all
  let style = null, floor = 0, scrolledAt = 0, touching = false, timer = 0, wheel = null;
  const onHome = () => location.pathname === '/' && !document.documentElement.hasAttribute('data-igapp-regular');
  const onFollowing = () => onHome() && [null, 'home', 'following'].includes(new URLSearchParams(location.search).get('variant'));

  let seen = new Map(), rows = false, saving = 0; // id -> when first seen; rows: the switch
  const opened = new Set(), store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  for (const [k, t] of Object.entries(store.get(KEY))) if (Date.now() - t < DAYS * 864e5) seen.set(k, t);
  const visit = store.get(VISIT), reloaded = performance.navigation.type === 1; // (WebKit has no navigation entry this early)
  if (!(visit.start && Date.now() - visit.last < SAME_VISIT && !reloaded)) visit.start = Date.now();
  const save = () => {
    saving = 0; visit.last = Date.now(); store.set(VISIT, visit);
    while (seen.size > MAX) seen.delete(seen.keys().next().value);
    store.set(KEY, Object.fromEntries(seen));
  };
  addEventListener('pagehide', () => { if (seen.size) save(); });
  /** What a post should be: "gone" (hidden by the filter), "row" (seen before this visit) or "" (as it is). */
  const kindOf = (post) => {
    if (post.hasAttribute('data-igx')) return 'gone';
    if (!rows || !seen.size || !onFollowing() || post.hasAttribute(FOLD)) return '';
    const id = idOf(post);
    return id && seen.get(id) < visit.start && !opened.has(id) && headOf(post) ? 'row' : '';
  };
  const isKind = (post, k) => k === 'gone' ? post.hasAttribute(FOLD) : k === 'row' ? post.hasAttribute(ROW) : true;
  /** The strip at the top of a post with the account's picture and name. */
  const headOf = (post) => { const h = post.querySelector('header'); let x = h; while (x && x.parentElement !== post) x = x.parentElement; return x; };
  const idOf = (post) => {
    const t = post.querySelector('a[href] time');
    const a = (t && t.closest('a[href]')) || post.querySelector('a[href*="/p/"], a[href*="/reel/"]');
    const m = a && /\/(?:p|reel)\/([A-Za-z0-9_-]{5,})/.exec(a.getAttribute('href') || '');
    return m ? m[1] : null;
  };
  /** The post's own place in the list: the post, or the box around it that is the list's child. */
  const cellOf = (post) => {
    let c = post;
    while (c.parentElement && c.parentElement.childElementCount === 1 && !c.parentElement.style.paddingTop && !c.parentElement.matches('main, body')) c = c.parentElement;
    return c.parentElement && c.parentElement.style.paddingTop ? c : post;
  };
  const inDialog = (el) => !!el.closest('[role="dialog"]');
  const posts = () => [...document.querySelectorAll('article')].filter((p) => !inDialog(p));
  /** Instagram's list: {items, end, more, loading, over: the limit is reached}, or null. `what`: "measure" or "more". */
  function list(what) {
    try { document.dispatchEvent(new CustomEvent('igapp-list', { detail: what || 'look' })); } catch { return null; }
    const v = document.documentElement.getAttribute('data-igapp-list');
    if (!v) return null;
    const [n, end, more, loading, over] = v.split(',').map(Number);
    return { items: n, end, more: !!more, loading: !!loading, over: !!over };
  }
  function css() {
    if (!style || !style.isConnected) { style = document.createElement('style'); style.id = 'igapp-style'; (document.head || document.documentElement).appendChild(style); }
    const text = `[${ROW}]{display:block !important;flex:0 0 ${ROW_PX}px !important;height:${ROW_PX}px !important;min-height:0 !important;max-height:${ROW_PX}px !important;margin:0 !important;padding:0 !important;border:0 !important;overflow:hidden !important;cursor:pointer}[${ROW}] *{pointer-events:none !important}article[${ROW}]>*{visibility:hidden !important}article[${ROW}]:not([data-igx])>[${HEAD}]{visibility:visible !important;height:${ROW_PX}px !important;min-height:0 !important;opacity:.6}`
      + `[${CELL}]{display:block !important;flex:0 0 1px !important;height:1px !important;min-height:0 !important;max-height:1px !important;margin:0 !important;padding:0 !important;border:0 !important;overflow:hidden !important;visibility:hidden !important;pointer-events:none !important}`
      // the page never gets shorter than what is on screen, so a fold below cannot pull it up
      + (floor ? `html{min-height:${floor}px !important}` : '')
      + '#igapp-wait{position:fixed;left:50%;top:58%;width:22px;height:22px;margin:-11px;border-radius:50%;border:2px solid rgba(128,128,128,.25);border-top-color:rgba(128,128,128,.9);animation:igapp-turn .8s linear infinite;pointer-events:none;z-index:1}@keyframes igapp-turn{to{transform:rotate(360deg)}}';
    if (style.textContent !== text) style.textContent = text;
  }
  function mark(post, kind) {
    if (kind === 'row') { for (const c of [post, cellOf(post)]) c.setAttribute(ROW, ''); headOf(post).setAttribute(HEAD, ''); return; }
    unrow(post);
    post.setAttribute(FOLD, ''); cellOf(post).setAttribute(CELL, '');
    at.set(post, Date.now());
    const id = idOf(post); if (id) ids.add(id);
  }
  function unrow(post) {
    if (!post.hasAttribute(ROW)) return;
    for (const c of [post, cellOf(post), ...post.querySelectorAll(`[${HEAD}]`)]) { c.removeAttribute(ROW); c.removeAttribute(HEAD); }
  }
  function unmark(post) {
    post.removeAttribute(FOLD); for (const c of [post, cellOf(post)]) c.removeAttribute(CELL);
    const id = idOf(post); if (id) ids.delete(id);
  }
  /** The bottom of Instagram's header where it stays at the top of the screen. */
  function headerBottom() {
    for (const el of document.elementsFromPoint(innerWidth / 2, 2)) for (let x = el; x && x !== document.body; x = x.parentElement) {
      if (/^(fixed|sticky)$/.test(getComputedStyle(x).position)) { const r = x.getBoundingClientRect(); if (r.height < 140) return Math.max(0, r.bottom); }
    }
    return 0;
  }
  const still = () => !touching && Date.now() - scrolledAt > STILL_MS;
  const later = (ms) => { if (!timer) timer = setTimeout(() => { timer = 0; tend(); }, ms); };

  function wait(on) {
    if (!on) { if (wheel) wheel.remove(); wheel = null; return; }
    if (!wheel || !wheel.isConnected) { wheel = document.createElement('div'); wheel.id = 'igapp-wait'; document.documentElement.appendChild(wheel); }
  }

  function tend() {
    if (!onHome() || !document.body) { floor = 0; if (style) css(); wait(false); return; }
    const all = posts(), H = innerHeight;
    const kinds = new Map(all.map((p) => [p, kindOf(p)]));
    for (const p of all) if (!kinds.get(p) && !p.hasAttribute(FOLD)) watch(p);
    if (!all.some((p) => kinds.get(p) || p.hasAttribute(FOLD))) { wait(false); return; }
    const l = list();
    if (!l) { wait(false); return; }
    let did = false;
    const cellsOf = () => all.filter((p) => !p.hasAttribute(FOLD)).map((p) => cellOf(p).getBoundingClientRect());
    const held = l.over && l.more && document.documentElement.scrollHeight - scrollY - H < H * 11; // past the limit, near the end
    // A post folded when the list put it back, that the filter has not hidden again: it is let out.
    for (const p of all) if (p.hasAttribute(FOLD) && !p.hasAttribute('data-igx')) { if (Date.now() - (at.get(p) || 0) > 1500) { unmark(p); did = true; } else later(400); }
    const want = held ? [] : all.filter((p) => !isKind(p, kinds.get(p))).map((p) => ({ p, r: cellOf(p).getBoundingClientRect() }));
    const below = want.filter((x) => x.r.top >= H), rest = want.filter((x) => x.r.top < H);
    const quiet = still();
    if (below.length || (rest.length && quiet)) {
      floor = Math.max(floor, Math.ceil(scrollY + H)); css();
      for (const x of below) mark(x.p, kinds.get(x.p));
      if (rest.length && quiet) {
        const top = headerBottom(), gone = new Set(rest.map((x) => x.p));
        const shown = all.filter((p) => !gone.has(p) && !p.hasAttribute(FOLD)).map((p) => ({ el: cellOf(p), r: cellOf(p).getBoundingClientRect() }));
        const blank = rest.find((x) => x.r.bottom > top);           // the first blank in sight
        const read = shown.find((x) => x.r.bottom > top + 1 && x.r.top < H && (!blank || x.r.top < blank.r.top)); // a post in sight above it
        // Held: the post being read; else the next shown post comes up to where the blank began.
        let el = null, to = 0;
        if (read) { el = read.el; to = read.r.top; }
        else if (blank) { const next = shown.find((x) => x.r.top >= blank.r.bottom - 1); el = next ? next.el : cellOf(blank.p); to = Math.max(blank.r.top, top); }
        else { const s = shown.find((x) => x.r.bottom > top); if (s) { el = s.el; to = s.r.top; } }
        for (const x of rest) mark(x.p, kinds.get(x.p));
        if (el) { const d = el.getBoundingClientRect().top - to; if (Math.abs(d) >= 1) scrollBy({ top: d, left: 0, behavior: 'instant' }); }
      }
      did = true;
    }
    if (rest.length && !quiet) later(STILL_MS + 20);
    if (did) list('measure');

    const folded = all.some((p) => p.hasAttribute(FOLD) || p.hasAttribute(ROW));
    const cells = cellsOf();
    const last = cells.length ? cells[cells.length - 1].bottom : 0;
    const short = folded && last < H * (1 + AHEAD), more = l.end < l.items || l.more;
    if (short && more && !l.over) {
      if (!did && !l.loading) list(l.end < l.items ? 'measure' : 'more');
      later(400);
    }
    // While posts are on their way and most of the screen is empty, it says so, unless Instagram's own wheel is in sight.
    const seen = cells.reduce((s, r) => s + Math.max(0, Math.min(H, r.bottom) - Math.max(0, r.top)), 0);
    wait(short && more && !l.over && seen < H * 0.35);
    // The page's floor goes once the feed is long enough by itself, or follows the screen up.
    if (floor && quiet) { const need = Math.ceil(scrollY + H), f = last + scrollY >= need ? 0 : Math.min(floor, need); if (f !== floor) { floor = f; css(); } }
  }
  // A folded post put back by the list: folded before the list measures it (this runs before the next frame).
  new MutationObserver((ms) => {
    if (!onHome()) return;
    let look = false;
    for (const m of ms) {
      if (m.type === 'attributes') { look = true; continue; }
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        look = true;
        if (!ids.size && !rows) continue;
        for (const p of n.matches('article') ? [n] : n.querySelectorAll('article')) {
          if (p.hasAttribute(FOLD) || p.hasAttribute(ROW) || inDialog(p)) continue;
          const k = ids.has(idOf(p)) ? 'gone' : kindOf(p);
          if (k && (style || list())) { css(); mark(p, k); }
        }
      }
    }
    if (look) later(30);
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-igx'] });
  addEventListener('scroll', (e) => { if (e.isTrusted) { scrolledAt = Date.now(); if (style) later(60); } }, { capture: true, passive: true });
  for (const ev of ['touchstart', 'wheel']) addEventListener(ev, () => { if (ev === 'touchstart') touching = true; if (style) later(60); }, { capture: true, passive: true });
  for (const ev of ['touchend', 'touchcancel']) addEventListener(ev, (e) => { touching = e.touches.length > 0; scrolledAt = Date.now(); if (style) later(STILL_MS + 20); }, { capture: true, passive: true });
  // ---- what has been seen, a row opened, the switch ----
  const timers = new Map();
  const io = new IntersectionObserver((es) => {
    for (const { target: p, isIntersecting, intersectionRatio } of es) {
      clearTimeout(timers.get(p)); timers.delete(p);
      if (isIntersecting && intersectionRatio >= 0.5) timers.set(p, setTimeout(() => note(p), SEEN_MS));
    }
  }, { threshold: 0.5 });
  const watched = new WeakSet();
  function watch(post) { if (!watched.has(post)) { watched.add(post); io.observe(post); } }
  function note(post) {
    timers.delete(post);
    if (!onFollowing() || document.hidden || ['data-igx', 'data-igf-gone', FOLD, ROW].some((a) => post.hasAttribute(a))) return;
    const id = idOf(post);
    if (!id || seen.has(id)) return;
    seen.set(id, Date.now());
    if (!saving) saving = setTimeout(save, 400);
  }
  document.addEventListener('click', (e) => {
    const cell = e.target && e.target.closest && e.target.closest(`[${ROW}]`);
    if (!cell) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const post = cell.matches('article') ? cell : cell.querySelector('article');
    opened.add(idOf(post)); unrow(post); list('measure'); // it opens downward: nothing above it moves
  }, true);
  // Switched in the menu: the feed is loaded again that way at once (nothing on it has to change size in place). On any
  // other page, or with something half written, it is so from the next time posts are drawn.
  const turn = (on) => {
    if (rows === on) return;
    rows = on;
    if (onFollowing() && globalThis.IGApp && !globalThis.IGApp.holdsWork()) location.reload();
  };
  document.addEventListener('igs-on', () => turn(true));
  document.addEventListener('igs-off', () => turn(false));
  // The bridge's script comes after this one.
  setTimeout(() => { try { Promise.resolve(globalThis.IGFilterBridge.seenOn()).then((on) => { rows = on !== false; later(30); }, () => {}); } catch {} });
  addEventListener('popstate', () => later(30), true);
})();
