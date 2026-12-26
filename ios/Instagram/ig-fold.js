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
//   - This file is the only thing that keeps the place (one()). The browser's own scroll anchoring is off on the feed: from
//     WebKit 27 it corrects for a fold too, and not for the post put back at full height just before it, so each hidden
//     post put back above the screen moved the page up by a whole post, again and again.
//
// Seen. A post at least half on screen for a second is noted by its id, in this account's own page storage on the phone
// and nowhere else (6000 posts, 30 days). It stays open for the rest of the visit; from the next fresh load it is a row.
// A page loaded again within ten minutes, not by a reload, is the same visit (the app puts it back at the same place).
// Only on the Following feed. A post the filter hides is never noted and never a row. The switch is the app's menu,
// "Collapse seen posts" (IGFilterBridge.seenOn, the events igs-on and igs-off).
(() => {
  if (globalThis.__igFold || !/(^|\.)instagram\.com$/i.test(location.hostname)) return;
  globalThis.__igFold = true;
  const FOLD = 'data-igx-fold', CELL = 'data-igapp-fold', ROW = 'data-igapp-row', HEAD = 'data-igapp-head', AGE = 'data-igapp-age';
  const ROW_PX = 44, SEEN_MS = 1000, SAME_VISIT = 10 * 60e3, KEY = 'igapp.seen.v1', VISIT = 'igapp.visit.v1', MAX = 6000, DAYS = 30;
  const AHEAD = 2;         // screens of posts wanted below the screen
  const STILL_MS = 140;    // no scroll or touch for this long: the page is still
  const LET_OUT = 8000;    // a post put back and folded, not hidden again by the filter for this long, is let out (a busy phone is slow)
  const ids = new Set();   // posts folded, by their id
  const at = new WeakMap(); // folded post -> when, to undo one the filter does not hide after all
  let style = null, floor = 0, scrolledAt = 0, touching = false, timer = 0, wheel = null;
  const onHome = () => location.pathname === '/';
  const onFollowing = () => onHome() && [null, 'home', 'following'].includes(new URLSearchParams(location.search).get('variant'));

  let seen = new Map(), rows = false, saving = 0; // id -> when first seen; rows: the switch
  const opened = new Set(), store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  for (const [k, t] of Object.entries(store.get(KEY))) if (Date.now() - t < DAYS * 864e5) seen.set(k, t);
  const visit = store.get(VISIT), reloaded = performance.navigation.type === 1; // (WebKit has no navigation entry this early)
  const born = Date.now();
  if (!(visit.start && Date.now() - visit.last < SAME_VISIT && !reloaded)) visit.start = Date.now();
  // What it did, in numbers only, for the mini PC ("diag:rows", IGFilterBridge.diag): posts met, seen before this visit, made
  // rows, hidden, folded; those with no id or no strip; whether Instagram's list was found. A line some seconds into a
  // page and when it is left, if anything changed.
  const counts = { noid: 0, nolist: 0 }, sets = Object.fromEntries(['posts', 'old', 'row', 'nohead', 'gone', 'fold', 'noted', 'open'].map((k) => [k, new Set()]));
  const tally = (k, id) => { if (sets[k].size < 999) sets[k].add(id); };
  const kept = seen.size; let told = '', lines = 0;
  function tell() {
    if (lines >= 12 || !onHome()) return;
    const n = { on: +rows, again: +(visit.start < born), rel: +reloaded, kept, ...counts };
    for (const k in sets) n[k] = sets[k].size;
    const l = list(); n.list = +!!l; if (l) { n.items = l.items; n.over = +l.over; }
    const text = JSON.stringify(n);
    if (text === told) return;
    try { globalThis.IGFilterBridge.diag('rows', n); told = text; lines++; } catch {}
  }
  setTimeout(tell, 8000);
  addEventListener('pagehide', tell); document.addEventListener('visibilitychange', () => { if (document.hidden) tell(); });
  const save = () => {
    saving = 0; visit.last = Date.now(); store.set(VISIT, visit);
    while (seen.size > MAX) seen.delete(seen.keys().next().value);
    store.set(KEY, Object.fromEntries(seen));
  };
  addEventListener('pagehide', () => { if (seen.size) save(); });
  /** What a post should be: "gone" (hidden by the filter), "row" (seen before this visit) or "" (as it is). */
  const kindOf = (post, clipFirst) => {
    if (post.hasAttribute('data-igx')) { tally('gone', idOf(post)); return 'gone'; }
    if (!onFollowing() || post.hasAttribute(FOLD)) return '';
    const id = idOf(post);
    if (!id) { counts.noid++; return ''; }
    tally('posts', id);
    if (!(seen.get(id) < visit.start)) return '';
    tally('old', id);
    if (!rows || opened.has(id)) return '';
    if (clipFirst || headOf(post)) return 'row'; // (clipFirst: mark() looks for the strip once the post is clipped)
    tally('nohead', id);
    return '';
  };
  const isKind = (post, k) => k === 'gone' ? post.hasAttribute(FOLD) : k === 'row' ? post.hasAttribute(ROW) : true;
  /** The strip at the top of a post with the account's picture and name. Instagram's feed post has no <header>: the strip
   *  is the largest box round the first link to an account that is still a strip, whether it stands above the picture or
   *  lies over it (a tall video). Read the same whether the post is clipped to a row or not. */
  const HEAD_MAX = 100;
  const headOf = (post) => {
    const known = post.querySelector(`[${HEAD}]`); if (known) return known;
    const top = post.getBoundingClientRect().top, tall = (el) => Math.max(el.scrollHeight, el.getBoundingClientRect().height);
    for (const a of post.querySelectorAll('a[href]')) {
      if (!a.textContent.trim() || !/^\/[\w.]+\/?$/.test(new URL(a.href, location.href).pathname)) continue;
      const r = a.getBoundingClientRect();
      if (!r.height || r.top - top > HEAD_MAX) return null; // not laid out, or the one under the caption
      let x = a; while (x.parentElement !== post && tall(x.parentElement) <= HEAD_MAX) x = x.parentElement;
      return x.parentElement === post && tall(post) <= HEAD_MAX ? null : x; // a post not drawn yet is all strip
    }
    return null;
  };
  /** How long ago, for a row whose strip does not say it (on a phone the time stands under the caption). */
  const ageOf = (post, head) => {
    const t = post.querySelector('time[datetime]'), m = t && !head.contains(t) ? (Date.now() - Date.parse(t.dateTime)) / 60e3 : NaN;
    return !(m >= 0) ? '' : m < 60 ? Math.max(1, Math.floor(m)) + 'm' : m < 1440 ? Math.floor(m / 60) + 'h' : m < 10080 ? Math.floor(m / 1440) + 'd' : Math.floor(m / 10080) + 'w';
  };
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
    const text = `[${ROW}]{display:block !important;flex:0 0 ${ROW_PX}px !important;height:${ROW_PX}px !important;min-height:0 !important;max-height:${ROW_PX}px !important;margin:0 !important;padding:0 !important;border:0 !important;overflow:hidden !important;cursor:pointer}[${ROW}] *{pointer-events:none !important}article[${ROW}]>*{visibility:hidden !important}article[${ROW}]{position:relative !important}article[${ROW}] [${HEAD}]{position:absolute !important;inset:0 0 auto 0 !important;width:100% !important;height:${ROW_PX}px !important;min-height:0 !important;margin:0 !important;padding:0 16px !important;box-sizing:border-box !important;display:flex !important;align-items:center !important;background:none !important;opacity:.6}article[${ROW}] [${HEAD}]>:only-child{width:100%}`
      + `article[${ROW}]:not([data-igx]) [${HEAD}]{visibility:visible !important}article[${ROW}] [${HEAD}] *{color:rgb(var(--ig-primary-text,0,0,0)) !important}article[${ROW}] [${HEAD}] :is(button,[role="button"]):not(:has(img,canvas)){visibility:hidden !important}`
      + `article[${ROW}]:not([data-igx]) [${HEAD}][${AGE}]::after{content:attr(${AGE});position:absolute;right:16px;color:rgb(var(--ig-primary-text,0,0,0));font-size:13px}`
      + `[${CELL}]{display:block !important;flex:0 0 1px !important;height:1px !important;min-height:0 !important;max-height:1px !important;margin:0 !important;padding:0 !important;border:0 !important;overflow:hidden !important;visibility:hidden !important;pointer-events:none !important}`
      // the page never gets shorter than what is on screen, so a fold below cannot pull it up
      + (floor ? `html{min-height:${floor}px !important}` : '')
      + '#igapp-wait{position:fixed;left:50%;top:58%;width:22px;height:22px;margin:-11px;border-radius:50%;border:2px solid rgba(128,128,128,.25);border-top-color:rgba(128,128,128,.9);animation:igapp-turn .8s linear infinite;pointer-events:none;z-index:1}@keyframes igapp-turn{to{transform:rotate(360deg)}}';
    if (style.textContent !== text) style.textContent = text;
  }
  let anchor = null;
  function one() {
    if ((anchor && anchor.isConnected) || !document.documentElement) return;
    anchor = document.createElement('style'); anchor.id = 'igapp-anchor';
    anchor.textContent = 'html[data-igf-home],html[data-igf-home] body{overflow-anchor:none !important}'; // (the mark: ig-filter.js, homeMark)
    (document.head || document.documentElement).appendChild(anchor);
  }
  one();
  const clip = (post) => { for (const c of [post, cellOf(post)]) c.setAttribute(ROW, ''); };
  function mark(post, kind) {
    if (kind === 'row') {
      clip(post);
      const h = headOf(post); if (!h) { unrow(post); return; }
      const age = ageOf(post, h); h.setAttribute(HEAD, ''); if (age) h.setAttribute(AGE, age); tally('row', idOf(post));
      return;
    }
    unrow(post);
    post.setAttribute(FOLD, ''); cellOf(post).setAttribute(CELL, '');
    at.set(post, Date.now());
    const id = idOf(post); tally('fold', id); if (id) ids.add(id);
  }
  function unrow(post) {
    if (!post.hasAttribute(ROW)) return;
    for (const c of [post, cellOf(post), ...post.querySelectorAll(`[${HEAD}]`)]) for (const k of [ROW, HEAD, AGE]) c.removeAttribute(k);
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
  let due = 0, foldedAt = 0;
  const later = (ms) => { // the soonest one wins: a slow look already waiting does not hold up a quick one
    const t = Date.now() + ms;
    if (timer) { if (due <= t) return; clearTimeout(timer); }
    due = t; timer = setTimeout(() => { timer = 0; tend(); }, ms);
  };

  function wait(on) {
    if (!on) { if (wheel) wheel.remove(); wheel = null; return; }
    if (!wheel || !wheel.isConnected) { wheel = document.createElement('div'); wheel.id = 'igapp-wait'; document.documentElement.appendChild(wheel); }
  }

  function tend() {
    one();
    if (!onHome() || !document.body) { floor = 0; if (style) css(); wait(false); return; }
    if (document.documentElement.hasAttribute('data-igapp-looking') && !document.hidden) { later(20); return; } // the list is measuring (ig-app-page.js)
    const all = posts(), H = innerHeight;
    const kinds = new Map(all.map((p) => [p, kindOf(p)]));
    for (const p of all) if (!kinds.get(p) && !p.hasAttribute(FOLD)) watch(p);
    if (!all.some((p) => kinds.get(p) || p.hasAttribute(FOLD))) { wait(false); return; }
    const l = list();
    if (!l) { counts.nolist++; wait(false); return; }
    let did = false;
    const cellsOf = () => all.filter((p) => !p.hasAttribute(FOLD)).map((p) => cellOf(p).getBoundingClientRect());
    const held = l.over && l.more && document.documentElement.scrollHeight - scrollY - H < H * 11; // past the limit, near the end
    // A post folded when the list put it back, that the filter has not hidden again: it is let out.
    for (const p of all) if (p.hasAttribute(FOLD) && !p.hasAttribute('data-igx')) { if (Date.now() - (at.get(p) || 0) > LET_OUT) { unmark(p); did = true; } else later(400); }
    const want = held ? [] : all.filter((p) => !isKind(p, kinds.get(p))).map((p) => ({ p, r: cellOf(p).getBoundingClientRect() }));
    // Below the screen, or in sight with no shown post after it in sight: folded at once, since nothing in sight moves.
    // (So a hidden post drawn at the end of the feed is not an empty screen until the page is still.)
    const fades = new Set(want.map((x) => x.p)), top0 = want.some((x) => x.r.top < H) ? headerBottom() : 0;
    const lastShown = Math.max(top0, ...all.filter((p) => !fades.has(p) && !p.hasAttribute(FOLD)).map((p) => cellOf(p).getBoundingClientRect()).filter((r) => r.top < H).map((r) => r.bottom));
    const free = (x) => x.r.top >= H || (kinds.get(x.p) === 'gone' && x.r.top >= lastShown - 1);
    const below = want.filter(free), rest = want.filter((x) => !free(x));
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
      did = true; foldedAt = Date.now();
    }
    if (rest.length && !quiet) later(STILL_MS + 20);
    if (did) list('measure');

    const folded = all.some((p) => p.hasAttribute(FOLD) || p.hasAttribute(ROW));
    const cells = cellsOf();
    const last = cells.length ? cells[cells.length - 1].bottom : 0;
    const short = folded && last < H * (1 + AHEAD), more = l.end < l.items || l.more;
    if (short && more && !l.over) {
      if (!did && !l.loading) { if (l.end < l.items) list('measure'); else if (Date.now() - foldedAt >= 390) list('more'); } // (more is asked for no sooner after a fold than that)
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
    one();
    let look = false;
    const back = [];
    for (const m of ms) {
      if (m.type === 'attributes') { look = true; continue; }
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        look = true;
        if (!ids.size && !rows) continue;
        for (const p of n.matches('article') ? [n] : n.querySelectorAll('article')) {
          if (p.hasAttribute(FOLD) || p.hasAttribute(ROW) || inDialog(p)) continue;
          const k = ids.has(idOf(p)) ? 'gone' : kindOf(p, true);
          if (k && (style || list())) { css(); if (k === 'row') { clip(p); back.push(p); } else mark(p, k); }
        }
      }
    }
    // Every one is clipped before the first is measured: laid out at full height even for a moment, the page would move.
    for (const p of back) mark(p, 'row');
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
    seen.set(id, Date.now()); tally('noted', id);
    if (!saving) saving = setTimeout(save, 400);
  }
  document.addEventListener('click', (e) => {
    const cell = e.target && e.target.closest && e.target.closest(`[${ROW}]`);
    if (!cell) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const post = cell.matches('article') ? cell : cell.querySelector('article');
    opened.add(idOf(post)); tally('open', idOf(post)); unrow(post); list('measure'); // it opens downward: nothing above it moves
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
