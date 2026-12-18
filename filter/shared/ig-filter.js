// The Instagram filter, in the page. Runs at document start on instagram.com in the iPhone Browser, in the Instagram
// app built from it, and in the laptop extension. The rules are in rules.js; the image classifier is reached through
// IGFilterBridge, which each place provides:
//   IGFilterBridge.classifyUrl(url)   -> Promise<scores | {_error} | null>   an image on Instagram's CDN, judged on the device
//   IGFilterBridge.classifyData(data) -> Promise<scores | {_error} | null>   a data: URL (a video frame drawn here)
//   IGFilterBridge.classifyRect(rect) -> Promise<scores | {_error} | null>   what is on screen there (a playing video), optional
//   IGFilterBridge.stat(name)         -> count one event on the device (why a post was hidden), optional
//   IGFilterBridge.warm()             -> start loading the model now, optional
//   IGFilterBridge.width()            -> Promise<how many pictures the judge takes at a time>, optional
//
// Surfaces: the feed (<article>), post pages, profile grids (posts, reels, tagged), Explore and search grids, the reel
// viewer, stories, messages; pictures as <img> or as a CSS background on the tile; avatars and story rings only when
// they are shown large (120 px or more).
// What it does: a post or Reel that a rule flags is hidden without a word: in the feed and the reel viewer it collapses
// as if it were not there; in a grid the tile is taken out and the tiles after it close up (before, it stayed a blank).
// A tile still being checked stays a plain blank in the page's own colour. There is no reveal, no blur, no setting and
// no switch; a blank tile cannot be tapped. Pictures from Instagram's CDN are held invisible until judged.
// One that could not be judged yet (the model still loading, the picture not readable) is hidden the same way and tried
// again at 5, 20 and 60 seconds: it fills in quietly once judged clean, and stays hidden if flagged or never judged.
// The reason is counted on the device (IGFilterBridge.stat), never shown on the page. Videos are judged by their
// poster, a drawn frame, then every two seconds while they play. Feed, Reels, messages, profiles and posting stay.
// Started by the filter config gate where there is one (the laptop: FilterGate runs it once the signed config is read),
// at once everywhere else. FilterFeature(name) says whether a feature is on for this page; with no gate, always.
(function (run) { const G = globalThis.FilterGate; if (G && G.when) G.when(run); else run(); })(function () {
  const F = (name, href) => { const f = globalThis.FilterFeature; return typeof f !== "function" || f(name, href); };
  'use strict';
  const g = globalThis;
  if (g.__igFilter) return;
  // Instagram, and Facebook (the Facebook app built from the Browser, and facebook.com): the same
  // judges and the same discreet removal; only the shape of a post differs (unitOf), and Facebook's ads and suggested
  // injections are rules of their own in rules.js.
  const SITE = /(^|\.)instagram\.com$/i.test(location.hostname) ? 'instagram'
    : /(^|\.)(facebook\.com|messenger\.com)$/i.test(location.hostname) ? 'facebook' : null;
  if (!SITE) return;
  const RULES = g.IGFilterRules;
  const BRIDGE = g.IGFilterBridge;
  if (!RULES || !BRIDGE) return;

  const MEDIA_HOST = /(^|\.)(cdninstagram\.com|fbcdn\.net|fbsbx\.com)$/i;
  const CFG = g.IGFilterConfig || {}; // filter-config.js, also shown on the Devices dashboard
  const SMALL = CFG.smallPx || 120;                                // rendered px: avatars, icons and small story rings are not judged
  const FRAME_EVERY = (CFG.frameEverySeconds || 2) * 1000;         // between frame checks while a video plays
  const RETRY = g.__igFilterRetry || (CFG.retrySeconds || [5, 20, 60]).map((x) => x * 1000); // tests shorten it
  const state = { removed: 0, judged: 0, failed: 0, ready: false, held: 0 };
  g.__igFilter = state;
  const stat = (name) => { try { BRIDGE.stat && BRIDGE.stat(name); } catch {} };
  // Instagram: everything is hidden by blanking it in place through the core (ig-core.js,
  // docs/instagram-filter-design.md): the box is kept and Instagram's own layout is never changed, so nothing
  // collapses, nothing is placed by hand and the page is never scrolled for it. Facebook keeps its old way.
  const CORE = SITE === 'instagram' ? g.IGCore || null : null;
  function blankUnit(unit, why) {
    const kind = /^(IMG|VIDEO|CANVAS)$/.test(unit.tagName) ? 'media' : 'content';
    if (CORE.blank(unit, why, kind)) return;
    // a unit the guard will not give up (it holds the page, a dialog, a field the user types in): its pictures, one by one
    for (const m of unit.querySelectorAll('img, video, canvas, [style*="background-image"]')) CORE.blank(m, why, 'media');
  }
  try { BRIDGE.warm && BRIDGE.warm(); } catch {}

  // ---- calm ----
  // How a held picture looks and how a judged one comes in, as numbers that can be tuned without a new build: the
  // signed rules data on the laptop (hide-rules.js TUNE, handed in as __igFilterTune), filter-config.js "calm"
  // elsewhere. None of them can show anything: a held picture is invisible whatever they say.
  //   holdShade             0 to 0.3: the grey drawn behind a held picture (0: the page's own colour)
  //   revealFadeMs          0 to 300: the one short fade of a picture judged clean that waited on screen (0: none)
  //   revealFadesPerSecond  0 to 20: at most this many fades a second; the rest just appear
  //   motionOff             1: never fade (the phone's Reduce Motion setting does the same by itself)
  const CALM = CFG.calm || {};
  const num = (...xs) => { for (const x of xs) if (typeof x === 'number' && Number.isFinite(x)) return x; return 0; };
  function tune() {
    const t = g.__igFilterTune || {};
    if (!F('ig.calm')) return { holdShade: 0, fadeMs: 0, fadesPerSecond: 0, motionOff: true }; // the config's "calm" off
    return {
      holdShade: Math.min(0.3, Math.max(0, num(t.holdShade, CALM.holdShade, 0.12))),
      fadeMs: Math.min(300, Math.max(0, num(t.revealFadeMs, CALM.revealFadeMs, 140))),
      fadesPerSecond: Math.min(20, Math.max(0, num(t.revealFadesPerSecond, CALM.revealFadesPerSecond, 4))),
      motionOff: num(t.motionOff, CALM.motionOff, 0) >= 1,
    };
  }
  let reduceMotion = false;
  try { const mq = matchMedia('(prefers-reduced-motion: reduce)'); reduceMotion = mq.matches; mq.addEventListener && mq.addEventListener('change', () => { reduceMotion = mq.matches; }); } catch {}

  // ---- styles: held media is invisible; a hidden post is gone, a hidden grid tile is blank, nothing answers a tap ------
  // A post hidden for good collapses (below); one still being checked, or never judged, does NOT: it keeps its height,
  // its pictures held invisible over a plain grey, so nothing under it moves while it is checked and nothing bounces
  // when it is shown or removed. One removed while it is on screen goes blank in place (data-igf-defer) and closes up
  // once it is off screen, so the feed never jumps under the eyes.
  const GONE = '[data-igf-gone]:not([data-igf-gone="checking"]):not([data-igf-gone="unjudged"]):not([data-igf-defer])';
  const cssText = (T) => [
    '[data-igf-hold]{visibility:hidden !important}',
    T.holdShade > 0 ? '[data-igf-shade]{background-color:rgba(128,128,128,' + T.holdShade + ') !important}' : '',
    '[data-igf-defer]{visibility:hidden !important;pointer-events:none !important}',
    // Instagram's feed is held still by hold() below, and only by it: the browser's own scroll anchoring is off.
    CORE ? '' : (SITE === 'instagram' ? 'html,body{overflow-anchor:none !important}' : ''),
    '@keyframes igf-in{from{opacity:0}to{opacity:1}}',
    T.fadeMs > 0 && !T.motionOff ? '[data-igf-in]{animation:igf-in ' + T.fadeMs + 'ms ease-out 1}' : '',
    '@media (prefers-reduced-motion: reduce){[data-igf-in]{animation:none !important}}',
    CORE ? '' : (GONE + ':not([data-igf-tile]):not([data-igf-slide-hold]):not([data-igf-cover]){display:none !important}'),
    // In the reel and story viewers a hidden slide is covered, not removed: the viewer measures its slides, so a slide
    // taken out of the layout left it blank and stuck. The slide keeps its box; its pictures and videos are invisible.
    '[data-igf-cover]{background:#000 !important}',
    '[data-igf-cover] img,[data-igf-cover] video,[data-igf-cover] [style*="background-image"],img[data-igf-cover],video[data-igf-cover],[data-igf-cover][style*="background-image"]{visibility:hidden !important}',
    // Hide a picture (the menu's Tools): while picking, the page is dimmed a little and says what to do.
    '#igf-pick{position:fixed !important;inset:0 !important;z-index:2147483647 !important;background:rgba(0,0,0,.22) !important;touch-action:none !important;-webkit-user-select:none !important;user-select:none !important;-webkit-touch-callout:none !important}',
    '#igf-pick-tip{position:fixed !important;left:50% !important;top:calc(env(safe-area-inset-top, 0px) + 14px) !important;transform:translateX(-50%) !important;padding:9px 16px !important;border-radius:18px !important;background:rgba(18,18,18,.92) !important;color:#fff !important;font:500 15px/1.2 -apple-system,BlinkMacSystemFont,system-ui,sans-serif !important;white-space:nowrap !important;pointer-events:none !important;z-index:2147483647 !important}',
    // A hidden feed post keeps one invisible pixel in the page instead of none: Instagram loads the next posts when the
    // last ones come into view, and a post with display:none never comes into view.
    CORE ? '' : ('article' + GONE + ':not([data-igf-tile]):not([data-igf-slide-hold]):not([data-igf-cover]){display:block !important;height:1px !important;min-height:0 !important;max-height:1px !important;margin:0 !important;padding:0 !important;border:0 !important;overflow:hidden !important;opacity:0 !important;pointer-events:none !important}'),
    '[data-igf-grid]{display:grid !important;grid-template-columns:repeat(var(--igf-cols,3),minmax(0,1fr)) !important;column-gap:var(--igf-cgap,0px) !important;row-gap:var(--igf-rgap,0px) !important}',
    '[data-igf-grid]>:not([data-igf-row]){grid-column:1/-1}',
    '[data-igf-row]{display:contents !important}',
    '[data-igf-row]>*{margin:0 !important;width:auto !important;min-width:0 !important;max-width:none !important}',
    '[data-igf-row]>[data-igf-cell-gone]{display:none !important}',
    '[data-igf-rows]>[data-igf-r]{display:block !important;position:relative !important;box-sizing:border-box !important;margin:0 !important;padding:0 !important;border:0 !important;overflow:visible !important;height:var(--igf-h) !important;min-height:0 !important;max-height:none !important}',
    '[data-igf-rows]>[data-igf-r]>[data-igf-c]{position:absolute !important;box-sizing:border-box !important;margin:0 !important;left:var(--igf-x) !important;top:var(--igf-y) !important;width:var(--igf-w) !important;height:var(--igf-ht) !important;min-width:0 !important;max-width:none !important;flex:none !important}',
    '[data-igf-rows]>[data-igf-r]>:not([data-igf-c]){display:none !important}',
    '[data-igf-rows] [data-igf-cell-gone]{display:none !important}',
    // A reel or story still being checked holds its place in the viewer (its picture held invisible), not collapsed.
    '[data-igf-slide-hold]{visibility:hidden !important}',
    '[data-igf-tile]{pointer-events:none !important}',
    '[data-igf-tile]>*{background:rgba(128,128,128,' + (T.holdShade > 0 ? T.holdShade : 0.12) + ') !important}',
    '[data-igf-tile]>* *,[data-igf-tile] img,[data-igf-tile] video{visibility:hidden !important}',
    // An avatar judged suggestive: a plain circle the same size, the picture moved out of sight (no icon, no word).
    'img[data-igf-avatar]{object-position:-99999px -99999px !important;background:rgba(128,128,128,.28) !important;border-radius:50% !important;visibility:visible !important}',
    // A profile flagged by its name or bio: no posts, reels or tagged grids.
    'html[data-igf-account] main a[href*="/p/"],html[data-igf-account] main a[href*="/reel/"],html[data-igf-account] main a[href*="/tv/"]{' + (CORE ? 'visibility:hidden !important;pointer-events:none !important' : 'display:none !important') + '}',
    CORE ? '' : ('[data-igf-bio]{display:none !important}'),
  ].join('');
  let css = cssText(tune());
  const addStyle = () => {
    const parent = document.head || document.documentElement;
    if (!parent || document.getElementById('igf-style')) return; // at document start there may be no <html> yet
    const s = document.createElement('style');
    s.id = 'igf-style';
    s.textContent = css;
    parent.appendChild(s);
  };
  addStyle();
  // New tuning handed in (the laptop's signed rules arrive after the page started): the style sheet follows.
  state.retune = () => { css = cssText(tune()); const s = document.getElementById('igf-style'); if (s && s.textContent !== css) s.textContent = css; };

  const isMediaUrl = (u) => { try { return MEDIA_HOST.test(new URL(u, location.href).hostname); } catch { return false; } };
  const onDirect = () => SITE === 'instagram' ? location.pathname.startsWith('/direct')
    : /(^|\.)messenger\.com$/i.test(location.hostname) || location.pathname.startsWith('/messages');

  // ---- the post a piece of media belongs to ------------------------------------------------------------------------
  // Feed and post pages: <article>. Grids (profile, Explore, search, the Reels tab of a profile): the tile's link.
  // Reels and stories: the largest ancestor that holds this one video. Messages: the media itself, so a thread stays.
  const FB_TILE = 'a[href*="/marketplace/item/"]';
  // A work surface (filter-config.js "work"): Ads Manager, Business Suite, the owner's Page's own views. A picture judged
  // suggestive there goes by itself, never the settings card, panel or post around it (whole Ads Manager
  // cards went because they held a video preview); and no ad or suggestion rule runs. Judged as everywhere; not judged
  // yet, still hidden.
  const onWork = () => !!(RULES.work && RULES.work.on(location.href));
  function unitOf(el) {
    if (onDirect() || onWork()) return el;
    if (SITE === 'facebook') {
      // A feed or group post, a Reel, a story card; a Marketplace listing's tile.
      const post = el.closest('[role="article"]') || el.closest('[data-pagelet^="FeedUnit"]');
      if (post) return post;
      const listing = el.closest(FB_TILE);
      if (listing) return listing;
    } else {
      // A profile's header is not a post: a picture there (the avatar) stands alone; the bio rule handles the header.
      if (el.closest('main header')) return el;
      const a = el.closest('article');
      if (a) return a;
      const tile = el.closest('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]');
      if (tile) return tile;
    }
    let u = el;
    // Up to the largest box that holds only this one piece (at most one video and one picture), so hiding one reel or
    // story never takes its neighbours with it. Never the page itself (a video story with only its avatar
    // beside it climbed to Instagram's whole app, and hiding it left a grey screen): not to a box that is or holds the
    // page's main area, its tab bar, a dialog or Instagram's root.
    const one = (p) => p.querySelectorAll('video').length <= 1 && p.querySelectorAll('img, [style*="background-image"]').length <= 1;
    const PAGE = 'main, [role="main"], [role="dialog"], nav, [data-igt-nav], [id^="mount"]';
    const tooBig = (p) => p === document.documentElement || p.parentElement === document.body || p.matches(PAGE) || !!p.querySelector(PAGE);
    while (u.parentElement && u.parentElement !== document.body && one(u.parentElement) && !tooBig(u.parentElement)) u = u.parentElement;
    return u;
  }

  function textOf(unit) {
    let t = unit.innerText || '';
    for (const img of unit.querySelectorAll('img[alt]')) t += '\n' + img.getAttribute('alt');
    return t.slice(0, 6000);
  }

  // ---- hiding ---------------------------------------------------------------------------------------------------------
  // A grid tile (a link to a post or reel on a profile, Explore or search) keeps its place as a blank of the same size;
  // anything else collapses. No text, no icon.
  const isTile = (unit) => unit.tagName === 'A' && (SITE === 'facebook' ? unit.matches(FB_TILE) && !unit.closest('[role="article"]')
    : /\/(p|reel|reels|tv)\//.test(unit.getAttribute('href') || '') && !unit.closest('article'));
  // The tile's own boxes stay exactly as Instagram laid them out: nothing is taken out of the page or put in; its first
  // boxes are painted a plain grey and everything inside them (pictures, videos, backgrounds, counts) is made
  // invisible, so the blank is always the tile's own size and nothing around it moves.
  function placeholder(unit) {
    if (!isTile(unit)) return;
    unit.setAttribute('data-igf-tile', '');
  }
  // Facebook only (Marketplace): a tile hidden for good leaves its grid and the rest close up, as before. Instagram's
  // grids are never re-laid out (below in hide()).
  // A tile hidden for good leaves the grid: its row is found (the nearest box whose siblings also hold tiles), the rows'
  // container becomes one grid with the same columns and gaps, and the tile's cell is dropped, so the tiles after it move
  // up. A tile still being checked keeps its blank (it may come back). Rows Instagram adds later are marked as they come.
  const TILE_SEL = SITE === 'facebook' ? FB_TILE : 'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]';
  const holdsTile = (el) => el.nodeType === 1 && !!(el.matches(TILE_SEL) || el.querySelector(TILE_SEL));
  const gridObs = new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.parentElement && n.parentElement.hasAttribute('data-igf-grid') && holdsTile(n)) n.setAttribute('data-igf-row', '');
  });
  // ---- Instagram's grids: the tiles close up and every row keeps a box Instagram can measure ----
  // A profile's grid is Instagram's list of rows (PolarisIGVirtualGrid over PolarisIGVirtualList): only the rows near
  // the screen are in the page, the rest is padding by the heights it measures, a row's height being where the next
  // row starts less where it starts. The way above (one CSS grid, the rows display:contents) gave every row no box, so
  // Instagram measured every row as nothing, took nothing out of the page again and thought the end of the grid was on
  // screen: from the first hidden tile it kept every row of the profile in the page and kept asking for more.
  // Here a row stays a box. With v of its c tiles still shown it is v/c of a row tall, so all the rows together are
  // exactly as tall as the closed-up grid, and what Instagram measures and pads is true. Its tiles are placed by
  // hand: the n-th tile still shown, counted from the top of the grid, sits in column n mod c of line floor(n / c),
  // which for a row is a little above or below its own box (never a whole row away). How many tiles are shown before
  // a row is read from where the row is (its top, in thirds of a row) or from a tile placed before, so nothing has to
  // be remembered about rows that are out of the page. A row of whole tiles at a whole line is left as Instagram made
  // it. Tiles hidden before are taken out as their row comes back, before they are judged again, so the grid does
  // not shuffle twice. Only ever takes out: nothing here shows a tile.
  const rowGrids = new WeakMap(), rowGridList = new Set();
  const tileIn = (cell) => (cell.matches(TILE_SEL) ? cell : cell.querySelector(TILE_SEL));
  const tileKey = (cell) => { const t = tileIn(cell); return t ? t.getAttribute('href') || '' : ''; };
  function measureRows(grid, row) {
    const rows = [...grid.children].filter(holdsTile);
    const cells = [...row.children].filter(holdsTile);
    if (cells.length < 2) return null;
    const a = cells[0].getBoundingClientRect(), b = cells[1].getBoundingClientRect();
    const i = rows.indexOf(row), other = rows[i + 1] || rows[i - 1];
    let py = 0;
    if (other) py = Math.abs(other.getBoundingClientRect().top - row.getBoundingClientRect().top);
    if (!(py > 0)) { const cs = getComputedStyle(row); py = row.getBoundingClientRect().height + (parseFloat(cs.marginBottom) || 0) + (parseFloat(cs.marginTop) || 0); }
    const cols = Math.max(...rows.map((r) => r.children.length), cells.length);
    if (!(a.width > 0 && a.height > 0 && b.left - a.left > 0 && py > 0)) return null;
    return { cols, px: b.left - a.left, py, w: a.width, h: a.height, width: grid.getBoundingClientRect().width, slot: new Map(), gone: new Set() };
  }
  function layoutRows(grid) {
    const st = rowGrids.get(grid);
    if (!st || !grid.isConnected) return;
    const rows = [...grid.children].filter((r) => r.nodeType === 1 && (holdsTile(r) || r.hasAttribute('data-igf-r')));
    if (!rows.length) return;
    // read: each row's tiles still shown (a tile hidden before is taken out at once), and where the first row is
    const shown = rows.map((row) => [...row.children].filter((c) => {
      if (!holdsTile(c)) return false;
      if (c.hasAttribute('data-igf-cell-gone')) return false;
      if (st.gone.has(tileKey(c))) { c.setAttribute('data-igf-cell-gone', ''); actedAt = performance.now(); return false; }
      return true;
    }));
    const before = new Array(rows.length).fill(null); // tiles shown before each row, from the top of the grid
    let known = -1;
    for (let i = 0; i < rows.length && known < 0; i++) for (let j = 0; j < shown[i].length; j++) {
      const t = st.slot.get(tileKey(shown[i][j]));
      if (t !== undefined) { before[i] = t - j; known = i; break; }
    }
    if (known < 0) { before[0] = Math.max(0, Math.round((rows[0].getBoundingClientRect().top - grid.getBoundingClientRect().top) * st.cols / st.py)); known = 0; }
    for (let i = known - 1; i >= 0; i--) before[i] = before[i + 1] - shown[i].length;
    for (let i = known + 1; i < rows.length; i++) before[i] = before[i - 1] + shown[i - 1].length;
    // write
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], vb = before[i], cells = shown[i];
      const plain = cells.length === st.cols && ((vb % st.cols) + st.cols) % st.cols === 0 && row.children.length === st.cols;
      if (plain) {
        if (row.hasAttribute('data-igf-r')) { row.removeAttribute('data-igf-r'); row.style.removeProperty('--igf-h'); for (const c of row.children) c.removeAttribute('data-igf-c'); }
      } else {
        row.setAttribute('data-igf-r', '');
        row.style.setProperty('--igf-h', (cells.length * st.py / st.cols) + 'px');
        for (const c of row.children) if (!cells.includes(c)) c.removeAttribute('data-igf-c');
      }
      for (let j = 0; j < cells.length; j++) {
        const c = cells[j], t = vb + j;
        const key = tileKey(c);
        if (key) st.slot.set(key, t);
        if (plain) continue;
        const col = ((t % st.cols) + st.cols) % st.cols, line = Math.floor(t / st.cols);
        c.setAttribute('data-igf-c', '');
        c.style.setProperty('--igf-x', (col * st.px) + 'px');
        c.style.setProperty('--igf-y', ((line - vb / st.cols) * st.py) + 'px');
        c.style.setProperty('--igf-w', st.w + 'px');
        c.style.setProperty('--igf-ht', st.h + 'px');
      }
    }
    if (st.slot.size > 6000) { let n = st.slot.size - 4000; for (const k of st.slot.keys()) { if (n-- <= 0) break; st.slot.delete(k); } }
  }
  const rowsObs = new MutationObserver((ms) => { const seen = new Set(); for (const m of ms) if (!seen.has(m.target)) { seen.add(m.target); layoutRows(m.target); } });
  if (SITE === 'instagram') addEventListener('resize', () => {
    for (const grid of [...rowGridList]) {
      if (!grid.isConnected) { rowGridList.delete(grid); continue; }
      const st = rowGrids.get(grid), w = grid.getBoundingClientRect().width;
      if (!st || !(w > 0) || !(st.width > 0) || Math.abs(w - st.width) < 1) continue;
      const k = w / st.width;
      st.px *= k; st.py *= k; st.w *= k; st.h *= k; st.width = w;
      layoutRows(grid);
    }
  }, { passive: true });
  function skipTileInRows(unit, cell, row, grid) {
    let st = rowGrids.get(grid);
    if (!st) {
      st = measureRows(grid, row);
      if (!st) return false;
      rowGrids.set(grid, st);
      rowGridList.add(grid);
      grid.setAttribute('data-igf-rows', '');
      rowsObs.observe(grid, { childList: true });
    }
    const key = tileKey(cell);
    if (key) st.gone.add(key);
    cell.setAttribute('data-igf-cell-gone', '');
    layoutRows(grid);
    return true;
  }
  function skipTile(unit) {
    if (CORE) return;
    // The cell: the nearest box (the tile or above) with a sibling that also holds a tile. Its parent is the row.
    let cell = unit;
    while (cell.parentElement && cell.parentElement !== document.body && ![...cell.parentElement.children].some((c) => c !== cell && holdsTile(c))) cell = cell.parentElement;
    if (cell === unit) return;  // tiles straight in one grid: the tile's own display:none already closes it up
    const row = cell.parentElement, grid = row && row.parentElement;
    if (!grid || grid === document.body || row === document.body) { placeholder(unit); return; } // no grid found: keep the blank
    // Instagram's rows of tiles side by side: the way above. Anything else (tiles one under another, Facebook): one grid.
    if (SITE === 'instagram' && !grid.hasAttribute('data-igf-grid') && skipTileInRows(unit, cell, row, grid)) return;
    if (!grid.hasAttribute('data-igf-grid')) {
      const cells = [...row.children].filter(holdsTile), rows = [...grid.children].filter(holdsTile);
      const a = cells[0] && cells[0].getBoundingClientRect(), b = cells[1] && cells[1].getBoundingClientRect();
      const r1 = rows[0] && rows[0].getBoundingClientRect(), r2 = rows[1] && rows[1].getBoundingClientRect();
      grid.style.setProperty('--igf-cols', String(Math.max(1, ...rows.map((r) => [...r.children].filter(holdsTile).length))));
      if (a && b) grid.style.setProperty('--igf-cgap', Math.max(0, Math.round(b.left - a.right)) + 'px');
      if (r1 && r2) grid.style.setProperty('--igf-rgap', Math.max(0, Math.round(r2.top - r1.bottom)) + 'px');
      for (const r of rows) r.setAttribute('data-igf-row', '');
      grid.setAttribute('data-igf-grid', '');
      gridObs.observe(grid, { childList: true });
    }
    row.setAttribute('data-igf-row', '');
    cell.setAttribute('data-igf-cell-gone', '');
  }
  // After a post collapses, Instagram is told the page moved, so it checks whether to load the next ones.
  const nudge = () => { try { dispatchEvent(new Event('scroll')); } catch {} };
  // A post above the screen that collapses or comes back must not move what is on screen: WebKit does not hold the
  // scroll still when the page above changes height, so a post still being checked, shown again seconds later after the
  // user scrolled past it, threw the feed back up. Facebook: the first post at or below the top of the screen is kept
  // where it was. Instagram: hold(), below.
  const POST_SEL = SITE === 'facebook' ? '[role="article"]' : 'article';
  function keepPlace(unit, change) {
    if (CORE) { actedAt = performance.now(); change(); return; }
    actedAt = performance.now();
    if (inViewer() || isTile(unit)) { change(); return; }
    if (HOLD) { hold(); change(); hold(unit); return; }
    if (unit.getBoundingClientRect().top >= 0) { change(); return; }
    const anchor = [...document.querySelectorAll(POST_SEL)].find((a) => a !== unit && !unit.contains(a) && !a.contains(unit) && a.getBoundingClientRect().top >= 0);
    const before = anchor && anchor.getBoundingClientRect().top;
    change();
    if (!anchor) return;
    const d = anchor.getBoundingClientRect().top - before;
    if (Math.abs(d) < 1) return;
    const sc = scrollerOf(anchor);
    if (sc) sc.scrollTop += d; else scrollBy(0, d);
  }
  // ---- Instagram's feed holds still ----
  // Instagram keeps only the posts near the screen in the page (its PolarisIGVirtualList): the ones scrolled past are
  // taken out and their room is left as padding, by the sizes it measures; when the page moves back up they are put in
  // again, as new elements at full height. A post this filter collapsed was measured at one pixel, so put in again it
  // pushed everything under it down by a whole post, and Instagram does not correct the scroll for that in a window
  // that scrolls. The filter then collapsed it again, and its own place-keeping kept the screen where the push had left
  // it by scrolling the page up, which made Instagram put in the next post above; when that one was hidden too, the
  // same again. So a run of hidden posts above threw the screen back by as many posts ("3 or so"). It started with any
  // move up the page: the user scrolling back, or the filter's own scroll when a post the user had passed was hidden late (a
  // picture judged after scrolling by, a video frame, a post still being checked). Chrome holds the screen still by
  // itself when the page above it changes (scroll anchoring); WebKit, so the iPhone, does not. So it is done here, for
  // anything that changes the page above the screen, ours or Instagram's: the post at the top of the screen is noted by
  // where it is in the page, and when it is found somewhere else without a scroll, the page is scrolled by the
  // difference, before the screen is drawn again. What is hidden is hidden exactly as before; only the scroll position
  // is kept.
  // Not at the very top of the page (new posts there are meant to show) and not in the reel and story viewers. The
  // browser's own scroll anchoring is switched off on Instagram (overflow-anchor: none, in the style sheet above), so
  // this is the one thing that holds the screen, everywhere. Earlier, hold() stood aside wherever the browser
  // said it anchors by itself (CSS.supports('overflow-anchor', 'auto')). The iPhone's WebKit now says so, and does not
  // hold the screen through these changes (WebKit 27.2: the feed model jumps the same with it on), so on the phone
  // hold() never ran: 0.1.107 and 0.1.113 reported no "feed-held" at all while the feed jumped. And where the browser
  // does anchor (Chrome), the two together corrected twice. "anchor-native" counts, once a page, a browser that says it
  // anchors, for the mini PC.
  const HOLD = SITE === 'instagram' && !CORE; // with the core nothing changes height, so there is nothing to hold
  try { if (HOLD && g.CSS && CSS.supports('overflow-anchor', 'auto')) stat('anchor-native'); } catch {}
  let actedAt = 0, heldAt = 0, heldBy = 0; // when the filter last collapsed or showed something; when hold() last scrolled, and how far
  let marks = [], markSc = null; // the posts on screen, top first: {el, at: its top in the page}
  const posOf = (sc) => (sc ? sc.scrollTop : g.scrollY || 0);
  // What the feed scrolls in (the window, or a box of Instagram's) is looked up once for each list of posts, not on
  // every scroll: finding it reads the style of every box above the post.
  const scOf = new WeakMap();
  const feedScroller = (el) => {
    const key = el.parentElement || el;
    if (scOf.has(key)) { const sc = scOf.get(key); if (!sc || sc.isConnected) return sc; }
    const sc = scrollerOf(el);
    scOf.set(key, sc);
    return sc;
  };
  function mark() {
    marks = []; markSc = null;
    if (inViewer()) return;
    let sc;
    for (const el of document.querySelectorAll(POST_SEL)) {
      const r = el.getBoundingClientRect();
      if (r.bottom <= 0) continue; // scrolled past
      if (sc === undefined) { sc = feedScroller(el); markSc = sc; }
      marks.push({ el, at: r.top + posOf(sc) });
      if (marks.length >= 3 || r.top > innerHeight) break;
    }
  }
  // `changed`: the post this filter has just collapsed or shown again. When it is the one at the top of the screen, the
  // next post is the one held (as before), so what is under it stays where it was.
  function hold(changed) {
    if (!HOLD) return 0;
    // A scroll inside the page (a post's pictures swiped sideways, a list in a sheet) is not the feed scrolling.
    if (changed && changed.type === 'scroll' && changed.target !== document && changed.target !== markSc) return 0;
    let d = 0;
    const m = changed && changed.nodeType === 1 ? marks.find((x) => x.el !== changed) : marks[0];
    if (m && m.el.isConnected && !inViewer() && (!markSc || markSc.isConnected)) {
      const pos = posOf(markSc);
      d = m.el.getBoundingClientRect().top + pos - m.at;
      if (Math.abs(d) < 1 || pos <= 0) d = 0;
      else {
        if (markSc) markSc.scrollTop += d; else { try { scrollBy({ top: d, left: 0, behavior: 'instant' }); } catch { scrollBy(0, d); } }
        state.held++;
        heldAt = performance.now(); heldBy = d;
        stat('feed-held');
      }
    }
    mark();
    return d;
  }
  const kindOf = (unit) => unit && unit.getAttribute && unit.getAttribute('data-igf-gone');
  // ---- the reel and story viewers: a hidden slide is skipped ----
  const inViewer = () => /^\/(reels?|stories)\//.test(location.pathname) || /\/reel\//.test(location.pathname);
  const onScreen = (el) => { const r = el.getBoundingClientRect(); const y = innerHeight / 2; return r.height > 0 && r.top <= y && r.bottom >= y; };
  const shownSlide = (el) => el && getComputedStyle(el).display !== 'none' && !el.hasAttribute('data-igf-gone') && !el.querySelector('[data-igf-gone]');
  function scrollerOf(el) {
    for (let x = el.parentElement; x && x !== document.body; x = x.parentElement) {
      const cs = getComputedStyle(x);
      if (/(auto|scroll)/.test(cs.overflowY) && x.scrollHeight > x.clientHeight + 1) return x;
    }
    return null;
  }
  /** After the slide on screen was hidden: the next one that is not, else the one before, else close the viewer. */
  function skipPast(unit, wasOnScreen) {
    if (!wasOnScreen) return;
    if (/^\/stories\//.test(location.pathname)) {
      const next = document.querySelector('button[aria-label="Next"], [role="button"][aria-label="Next"], [aria-label="Next story"]');
      const close = document.querySelector('button[aria-label="Close"], [role="button"][aria-label="Close"]');
      if (next) next.click(); else if (close) close.click(); else history.back();
      stat('skipped-story');
      return;
    }
    const sc = scrollerOf(unit);
    const slideOf = (x) => { if (!sc) return x; while (x && x.parentElement !== sc) x = x.parentElement; return x || unit; };
    const slide = slideOf(unit);
    let next = slide, prev = slide;
    while ((next = next && next.nextElementSibling) && !shownSlide(next)) {}
    while ((prev = prev && prev.previousElementSibling) && !shownSlide(prev)) {}
    const go = next || prev;
    if (!go) { history.back(); stat('skipped-reel'); return; }
    if (sc) sc.scrollTo({ top: go.offsetTop - sc.firstElementChild.offsetTop, behavior: 'instant' }); else go.scrollIntoView({ block: 'start', behavior: 'instant' });
    const v = go.querySelector('video');
    if (v && !v.hasAttribute('data-igf-hold')) { try { v.play(); } catch {} }
    stat('skipped-reel');
  }

  // A post removed while it is on the screen goes blank where it is and closes up once it has left the screen (
  // a post collapsing under the eyes moved everything below it, the feed's worst jolt). Off screen, it closes up at
  // once, and hold() keeps what is on screen still. Only feed posts; tiles and the viewers have their own ways.
  const deferIO = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((es) => {
      for (const e of es) {
        if (e.isIntersecting || !e.target.hasAttribute('data-igf-defer')) continue;
        deferIO.unobserve(e.target);
        keepPlace(e.target, () => e.target.removeAttribute('data-igf-defer'));
      }
    })
    : null;
  // (on screen: more than a sliver of it, 60 px, is in sight)
  const inView = (el) => { const r = el.getBoundingClientRect(); return r.height > 1 && r.bottom > 60 && r.top < innerHeight - 60; };
  // Posts hidden for good, by their id, so the same post put in the page again (Instagram's list takes posts out and
  // puts them back as new elements; React re-renders) is hidden again before it is drawn, never shown and taken out.
  const goneById = new Map(); // id -> [kind, why]
  const pending = (k) => k === 'checking' || k === 'unjudged';
  // ---- a hidden feed post folds away (2026-12-17: a Following feed of hidden posts read as one
  // tall grey column) ----
  // On the home feed a post hidden for good is not left as a grey blank the height of a post: it is folded out of the
  // feed (display:none), so the feed reads like Instagram's own with that post never there, and the next post loads
  // in its place. The blank stays underneath (data-igx), so nothing of it can show even if the fold is undone.
  // Only on the home feed (the profile grid, the viewers and an opened post keep their blank in place: their layouts
  // are measured, the grid broke when tiles were closed up) and only an <article> the core took whole.
  // When: a post below the screen, or any post while the page is still at its top (the first screen, as the feed
  // loads), folds at once: nothing above the screen moves, so the screen does not jump. A post hidden while it is in
  // sight stays blank until it has gone off the top of the screen and then folds, where the browser keeps the screen
  // still by itself (Chrome's scroll anchoring); in WebKit (the iPhone), which does not, it stays blank once read past.
  // Instagram's list keeps only the posts near the screen and puts the others back as new elements: a folded post is
  // folded again from the moment it is put back, by a style rule keyed to the post's own link (article:has(...)), so
  // its list measures it folded every time and never pushes the feed about (the jumps of November, README "The feed
  // holds still"). A post Instagram shows twice (a shared post) folds both times.
  const onHomeFeed = () => location.pathname === '/';
  const anchorsItself = (() => { try { const ua = navigator.userAgent || ''; return !(/AppleWebKit/.test(ua) && !/(Chrome|Chromium|Edg)\//.test(ua)) && CSS.supports('overflow-anchor', 'auto'); } catch { return false; } })();
  const foldIds = [];
  function foldStyle() {
    let st = document.getElementById('igf-fold');
    if (!st) { st = document.createElement('style'); st.id = 'igf-fold'; (document.head || document.documentElement).appendChild(st); }
    // (home feed only: html[data-igf-home], kept by homeMark below; an opened post, a profile are never folded)
    const sel = ['html[data-igf-home] article[data-igx-fold]'];
    // (never a post inside a dialog: on a wide screen an opened post is a dialog over the feed)
    for (const id of foldIds) for (const kind of ['p', 'reel']) sel.push(`html[data-igf-home] article:not([role="dialog"] article):has(a[href*="/${kind}/${id}/"])`);
    const text = sel.join(',') + '{display:none !important}';
    if (st.textContent !== text) st.textContent = text;
  }
  const foldIO = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => {
    for (const e of es) {
      if (e.isIntersecting) continue;
      // gone off the top of the screen (a post scrolled back up out of sight below stays blank until then)
      if (e.boundingClientRect.bottom <= 0 && anchorsItself) { foldIO.unobserve(e.target); fold(e.target, true); }
    }
  }) : null;
  // Off since 2026-12-18: with hidden posts folded to nothing, a feed where most posts are hidden got too short for
  // Instagram's list to ask for more, and the feed stopped loading on the phone. A hidden post is a blank its own
  // height again (the November rule: the feed keeps loading past it) until the fold keeps the list loading.
  const FOLD_ON = false;
  function fold(unit, now) {
    if (!FOLD_ON || !CORE || !onHomeFeed() || !unit || unit.tagName !== 'ARTICLE' || !unit.isConnected || unit.hasAttribute('data-igx-fold')) return false;
    if (!unit.hasAttribute('data-igx')) return false; // only a post the core blanked whole (never one it refused)
    if (!now) {
      const r = unit.getBoundingClientRect(), topOfPage = (g.scrollY || 0) < 40 && r.top >= 0;
      if (!(r.top >= innerHeight || topOfPage || r.height < 2)) { if (foldIO) foldIO.observe(unit); return false; }
    }
    unit.setAttribute('data-igx-fold', '');
    const id = (idOf(unit, null) || '').replace(/^instagram:/, '');
    if (/^[A-Za-z0-9_-]{5,}$/.test(id) && !foldIds.includes(id)) { foldIds.push(id); if (foldIds.length > 150) foldIds.shift(); }
    foldStyle();
    stat('folded');
    return true;
  }
  // The feed under a post opened over it (a wide screen: the address is the post's, the feed stays in the page under a
  // dialog) is still the home feed, so its folded posts stay folded and nothing moves under the dialog.
  const overFeed = () => /^\/(p|reel)\//.test(location.pathname) && !!document.querySelector('[role="dialog"]') && !!document.querySelector('article[data-igx-fold]');
  const homeMark = () => { const r = document.documentElement; if (!r) return; if (onHomeFeed() || (r.hasAttribute('data-igf-home') && overFeed())) { if (!r.hasAttribute('data-igf-home')) r.setAttribute('data-igf-home', ''); } else if (r.hasAttribute('data-igf-home')) r.removeAttribute('data-igf-home'); };
  homeMark(); setInterval(homeMark, 100); addEventListener('popstate', homeMark, true);
  g.__igFold = { fold, ids: foldIds, anchorsItself, on: FOLD_ON }; // for the tests

  /** Hides a post. kind: 'text', 'image', 'video' (for good) or 'checking' (to be tried again). */
  function hide(unit, kind, why) {
    if (!unit) return;
    const was = kindOf(unit);
    if (was && !pending(was)) return;      // already hidden for good
    if (pending(was) && kind === 'checking') return;
    const viewer = inViewer() && !isTile(unit);
    // The guard first (ig-core.js): a unit that is really the page (it holds the main area, a profile's tabs, a dialog,
    // a field the user types in) is never marked or taken. A people row then is not a row and is left; anything else gives up
    // its pictures one by one, so a flagged picture is still never shown.
    if (CORE && !viewer && kind !== 'checking' && !/^(IMG|VIDEO|CANVAS)$/.test(unit.tagName) && !unit.hasAttribute('data-igx') && CORE.refusal(unit, why || kind, 'content')) {
      if (why === 'account-name') return;
      // every picture and video in it, whatever its address, and any put in later (a carousel's next slide); if even
      // that is refused (the unit is the page itself), the ones in it now, one by one
      let n = 0;
      if (unit.hasAttribute('data-igx-media')) return;
      if (CORE.blankMedia(unit, why || kind)) n = 1;
      else for (const m of unit.querySelectorAll('img, video, canvas, [style*="background-image"]')) { if (m.tagName === 'VIDEO') { try { m.muted = true; m.pause(); } catch {} } if (!m.hasAttribute('data-igx') && CORE.blank(m, why || kind, 'media')) n++; }
      if (n) { state.removed++; stat('hidden-' + (why || kind)); const id = idOf(unit, null); if (id) goneById.set(id, [kind, why || kind]); }
      return;
    }
    const wasOnScreen = viewer && onScreen(unit);
    const defer = !CORE && kind !== 'checking' && why !== 'by-hand' && !viewer && !isTile(unit) && unit.tagName === 'ARTICLE' && deferIO && inView(unit) && !onDirect();
    keepPlace(unit, () => {
      if (viewer && kind === 'checking') unit.setAttribute('data-igf-slide-hold', ''); else unit.removeAttribute('data-igf-slide-hold');
      if (viewer && kind !== 'checking') unit.setAttribute('data-igf-cover', ''); // covered, never taken out of the viewer
      if (viewer) unit.setAttribute('data-igf-for', mediaKey(unit));
      if (defer) unit.setAttribute('data-igf-defer', '');
      unit.setAttribute('data-igf-gone', kind);
      unit.setAttribute('data-igf-why', why || kind);
    });
    if (defer) deferIO.observe(unit);
    if (kind !== 'checking' && !viewer) { const id = idOf(unit, null); if (id) { goneById.set(id, [kind, why || kind]); if (goneById.size > 4000) goneById.delete(goneById.keys().next().value); } }
    for (const v of unit.tagName === 'VIDEO' ? [unit] : unit.querySelectorAll('video')) { try { v.muted = true; v.pause(); } catch {} }
    // A grid tile, hidden for good or still being checked, keeps its box as a plain grey tile of its size. Instagram's
    // own layout is never changed: the grid is not closed up and no tile is moved.
    if (isTile(unit)) actedAt = performance.now();
    if (SITE === 'facebook' && kind !== 'checking' && isTile(unit)) skipTile(unit); else placeholder(unit);
    if (!CORE && !isTile(unit) && kind !== 'checking') setTimeout(nudge, 50); // only a post that closed up changes what Instagram measures
    if (CORE && !viewer && kind !== 'checking') { blankUnit(unit, why || kind); fold(unit); }
    if (kind !== 'checking') { state.removed++; stat('hidden-' + (why || kind)); if (viewer) skipPast(unit, wasOnScreen); }
    else { stat('checking-' + (why || 'unjudged')); retry(unit); }
  }
  // Shown again only when every held picture in it has now been judged clean (no tap, no control: the verdict).
  function restore(unit) {
    if (kindOf(unit) !== 'checking') return;
    keepPlace(unit, () => {
      unit.removeAttribute('data-igf-gone');
      unit.removeAttribute('data-igf-why');
      unit.removeAttribute('data-igf-tile');
      unit.removeAttribute('data-igf-slide-hold');
    });
    const ph = [...unit.children].find((c) => c.classList && c.classList.contains('igf-ph'));
    if (ph) ph.remove();
    stat('restored');
  }
  const gone = (el) => { const u = el.closest && el.closest('[data-igf-gone]'); return !!u && !pending(kindOf(u)); };
  // The viewers reuse their boxes: after a hidden story or reel, Instagram puts the next one's picture into the same
  // elements. A slide hidden for one picture is let go when its picture changes, and the new one is judged on its own
  // (held until then), so the next story is neither stuck blank nor shown unjudged.
  function mediaKey(unit) {
    let best = '', area = -1;
    for (const m of unit.matches && unit.matches('img, video, [style*="background-image"]') ? [unit] : unit.querySelectorAll('img, video, [style*="background-image"]')) {
      const r = m.getBoundingClientRect(), a = r.width * r.height;
      if (a > area) { area = a; best = keyOf(srcOf(m) || m.getAttribute('src') || ''); }
    }
    return best;
  }
  function releaseIfChanged(unit) {
    if (!unit || !unit.hasAttribute || !unit.hasAttribute('data-igf-for') || !inViewer()) return false;
    if (unit.getAttribute('data-igf-for') === mediaKey(unit)) return false;
    for (const a of ['data-igf-gone', 'data-igf-why', 'data-igf-cover', 'data-igf-slide-hold', 'data-igf-for']) unit.removeAttribute(a);
    retries.delete(unit);
    return true;
  }

  // ---- text ---------------------------------------------------------------------------------------------------------
  const textSeen = new WeakMap();
  function checkText(unit) {
    if (CORE && CORE.inCreation(unit)) return false;
    if (gone(unit)) return true;
    if (byHand.size) { const id = idOf(unit, null); if (id && byHand.has(id)) { hide(unit, 'image', 'by-hand'); return true; } }
    const t = textOf(unit);
    if (textSeen.get(unit) === t.length) return false;
    textSeen.set(unit, t.length);
    const hit = RULES.first('text', t, unit);
    if (hit) { hide(unit, 'text', hit === 'revealing-text' ? 'revealing-text' : 'text'); return true; }
    const u = RULES.first('unit', unit, { path: location.pathname, site: SITE, work: onWork() });
    if (u) { hide(unit, 'text', u); return true; }
    return false;
  }

  // ---- images -------------------------------------------------------------------------------------------------------
  // A verdict: { flagged, why } with why 'clean', 'explicit' | 'sexy' | 'combined', or 'unjudged-<reason>'.
  async function ask(fn) {
    let r = null;
    try { r = await fn(); } catch (e) { r = { _error: 'bridge' }; }
    // Judged only when both judges answered (nsfwjs and the revealing-clothing model); otherwise "still checking".
    if (r && !r._error && typeof r === 'object' && 'Neutral' in r && 'Revealing' in r) { state.judged++; const why = RULES.first('image', r) ? (RULES.explain(r) || 'sexy') : 'clean'; return { flagged: why !== 'clean', why, scores: r }; }
    state.failed++;
    return { flagged: null, why: 'unjudged-' + ((r && r._error) || 'none') };
  }
  const verdicts = new Map(); // url key -> Promise<verdict>, judged ones only
  // The same picture at another size (the grid's thumbnail and the opened post's full picture share the file name;
  // the size is in the address's query): flagged at any size, it is hidden at every size in the opened post, so the two
  // never get different decisions the looser way.
  const flaggedFiles = new Map(); // file name -> why
  const fileOf = (url) => { try { return new URL(url, location.href).pathname.split('/').pop(); } catch { return ''; } };
  const scoresOf = new Map(); // url key -> the two judges' scores (for a hand-hidden picture's record)
  const keyOf = (url) => url.split('?')[0] + '?' + (url.split('?')[1] || '').replace(/(^|&)(_nc_\w+|oh|oe|ccb|edm|ig_cache_key)=[^&]*/g, '');
  // The judge takes one picture at a time, and a feed asks for dozens at once (every slide of every carousel, posts
  // below the screen). Asked all at once, the pictures on screen waited behind all of them: grey boxes for seconds. So
  // the page keeps the queue: a few in flight (one being judged while the next are fetched), and each time one is done
  // the next is the picture nearest the screen: on screen first, then just below, a carousel's next slide, then the
  // rest. Nothing is shown sooner than before it is judged; only the order changes.
  // In flight: as many as the judge takes at a time (its lanes: two or three on the phone, clip.js) being judged, and
  // two more being fetched meanwhile. The bridge says how many lanes; until it has, the settings' number.
  let IN_FLIGHT = CFG.judgeInFlight || 4;
  try { Promise.resolve(BRIDGE.width && BRIDGE.width()).then((n) => { if (n > 0) { IN_FLIGHT = Math.min(8, n + 2); pump(); } }, () => {}); } catch {}
  const waiting = []; // { url, els: Set, resolve }
  const waitingByKey = new Map();
  let flying = 0;
  function nearness(els) {
    let best = Infinity;
    for (const el of els) {
      if (!el || !el.isConnected) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) { best = Math.min(best, 1e7); continue; }
      const dy = r.bottom < 0 ? -r.bottom * 2 : r.top > innerHeight ? r.top - innerHeight : 0; // above the screen: scrolled past
      const dx = r.right <= 0 ? -r.right : r.left >= innerWidth ? r.left - innerWidth + 1 : 0;   // a carousel's other slides
      best = Math.min(best, dy + dx * 1.5);
    }
    return best;
  }
  function pump() {
    while (flying < IN_FLIGHT && waiting.length) {
      let at = 0, near = Infinity;
      for (let i = 0; i < waiting.length; i++) { const d = nearness(waiting[i].els); if (d < near) { near = d; at = i; if (d === 0) break; } }
      const job = waiting.splice(at, 1)[0];
      waitingByKey.delete(keyOf(job.url));
      // A picture no longer on the page (Instagram takes posts far above the screen out again): not judged at all, so
      // the judge is free for what is coming. If it is put back, it is asked for again.
      if (near === Infinity && job.els.size) { for (const el of job.els) imgDone.delete(el); state.dropped = (state.dropped || 0) + 1; job.resolve({ flagged: null, why: 'unjudged-gone' }); continue; }
      flying++;
      ask(() => BRIDGE.classifyUrl(job.url)).then(job.resolve, () => job.resolve({ flagged: null, why: 'unjudged-bridge' })).finally(() => { flying--; pump(); });
    }
  }
  function queued(url, el) {
    const key = keyOf(url);
    const w = waitingByKey.get(key);
    if (w) { if (el) w.els.add(el); return w.promise; }
    const job = { url, els: new Set(el ? [el] : []) };
    job.promise = new Promise((r) => { job.resolve = r; });
    waiting.push(job);
    waitingByKey.set(key, job);
    queueMicrotask(pump); // a batch of pictures added together is ordered as one
    return job.promise;
  }
  // A scroll changes what is nearest; the next pick reads it fresh, so nothing else to do here.
  function judgeUrl(url, el) {
    const key = keyOf(url);
    if (verdicts.has(key)) { const w = waitingByKey.get(key); if (w && el) w.els.add(el); return verdicts.get(key); }
    const p = queued(url, el).then((v) => { if (v.flagged === null) verdicts.delete(key); else { if (v.flagged && SITE === 'instagram') { const f = fileOf(url); if (f) { flaggedFiles.set(f, v.why); if (flaggedFiles.size > 4000) flaggedFiles.delete(flaggedFiles.keys().next().value); } } stat(v.flagged ? 'judged-flagged' : 'judged-clean'); if (v.flagged) { try { BRIDGE.scored && BRIDGE.scored(v.why || 'image', v.scores); } catch {} } scoresOf.set(key, v.scores); known.set(key, v); if (known.size > 4000) known.delete(known.keys().next().value); } return v; });
    verdicts.set(key, p);
    if (verdicts.size > 4000) verdicts.delete(verdicts.keys().next().value);
    return p;
  }
  // The verdicts already in, readable at once: a picture put in the page again (a new element for the same picture,
  // after a re-render or a scroll back) takes its verdict before it is drawn: a clean one is never held again, a
  // flagged one's post is hidden before it shows. Only pictures actually judged are here, never one that could not be.
  const known = new Map(); // url key -> verdict

  const held = new WeakMap(); // unit -> Set of imgs held in it
  function holdIn(unit, img) { let s = held.get(unit); if (!s) held.set(unit, (s = new Set())); s.add(img); }
  // The picture an element shows: an <img>'s current source, or a CSS background (Instagram's reel and grid tiles are
  // often a <div> with an inline background-image, not an <img>).
  function srcOf(el) {
    if (el.tagName === 'IMG') return el.currentSrc || el.src || '';
    if (el.tagName === 'VIDEO') { const p = el.getAttribute('poster'); return p && isMediaUrl(p) ? new URL(p, location.href).href : ''; }
    const bg = (el.style && el.style.backgroundImage) || '';
    const m = bg.match(/url\(\s*(['"]?)(.*?)\1\s*\)/);
    return m ? m[2] : '';
  }
  const imgDone = new WeakMap(); // element -> the src judged
  // Runs fn once el has a box (it, or a box around it, was display:none). One wait per element; the latest fn wins.
  const sizeWaits = new WeakMap();
  const sizeRO = typeof ResizeObserver === 'function' ? new ResizeObserver((es) => {
    for (const e of es) {
      const el = e.target, fn = sizeWaits.get(el);
      // Taken out of the page: let it go; put back in, it is handled afresh.
      if (!el.isConnected) { sizeWaits.delete(el); sizeRO.unobserve(el); imgDone.delete(el); el.removeAttribute('data-igf-hold'); continue; }
      const r = el.getBoundingClientRect();
      if (!fn || (r.width === 0 && r.height === 0)) continue;
      sizeWaits.delete(el); sizeRO.unobserve(el);
      fn();
    }
  }) : null;
  function afterSized(el, fn) {
    if (!sizeRO) { setTimeout(fn, 500); return; }
    if (!sizeWaits.has(el)) sizeRO.observe(el);
    sizeWaits.set(el, fn);
  }
  // A picture judged clean is let go. One that had been waiting where the user could see it comes in with a short fade
  // instead of popping in; one judged before it was ever on screen just shows. How long it waited on screen is counted
  // on the device in five steps (wait-0: under 0.15 s or never on screen, wait-1: under 0.6 s, wait-2: under 1.5 s,
  // wait-3: under 4 s, wait-4: longer), so the grey boxes can be measured on the phone itself.
  const onScreenAt = new WeakMap(); // a held picture -> when it first was on screen while held
  const waitIO = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting && !onScreenAt.has(e.target)) onScreenAt.set(e.target, Date.now()); })
    : null;
  // The fade is the one short one, once per picture: never again for the same picture in a new element, at most
  // revealFadesPerSecond a second, never with Reduce Motion on or motionOff tuned.
  const faded = new Set(); // url keys that have had their fade
  let fadeTimes = [];
  function unshade(el) { const p = el.parentElement; if (p && p.hasAttribute('data-igf-shade') && !p.querySelector('[data-igf-hold]')) p.removeAttribute('data-igf-shade'); }
  function shade(el) {
    // The grey goes on the picture's own box (its parent, when that is the picture's size), never on a whole post.
    const p = el.parentElement;
    if (!p || p === document.body || p.matches('article, [role="article"], main')) return;
    const a = el.getBoundingClientRect(), b = p.getBoundingClientRect();
    if (a.width > 0 && Math.abs(a.width - b.width) <= 4 && Math.abs(a.height - b.height) <= 4) p.setAttribute('data-igf-shade', '');
  }
  function show(el) {
    el.removeAttribute('data-igf-hold');
    unshade(el);
    if (waitIO) waitIO.unobserve(el);
    const at = onScreenAt.get(el);
    onScreenAt.delete(el);
    const ms = at ? Date.now() - at : 0;
    stat('wait-' + (ms < 150 ? 0 : ms < 600 ? 1 : ms < 1500 ? 2 : ms < 4000 ? 3 : 4));
    if (ms < 120 || !el.isConnected) return;
    const T = tune(), key = keyOf(srcOf(el) || '');
    if (!T.fadeMs || T.motionOff || reduceMotion || faded.has(key)) return;
    const now = performance.now();
    fadeTimes = fadeTimes.filter((t) => now - t < 1000);
    if (fadeTimes.length >= T.fadesPerSecond) return;
    fadeTimes.push(now);
    faded.add(key);
    if (faded.size > 4000) faded.delete(faded.values().next().value);
    el.setAttribute('data-igf-in', '');
    setTimeout(() => el.removeAttribute('data-igf-in'), T.fadeMs + 80);
  }
  // Facebook: a picture that does not come from Facebook's own picture hosts (a GIF from a GIF service, a picture a
  // page embeds from elsewhere) cannot be fetched and judged on the phone, so it used to show unjudged. It is now held
  // for good: not shown, with no label, like a picture that could never be judged. Small ones (icons, emoji, under the
  // avatar size) are let go, as everywhere. If its address later becomes one of Facebook's, it is judged like any
  // other. Only the picture goes; the post and its words stay and are judged by the text rules. Not Facebook's own
  // pages' pictures (facebook.com itself serves the sign-in check's picture, never people's photos, which come from its
  // picture hosts): those are left as they were.
  const isOwnPage = (u) => { try { return /(^|\.)(facebook\.com|messenger\.com)$/i.test(new URL(u, location.href).hostname); } catch { return false; } };
  function handleForeign(img, src) {
    if (imgDone.get(img) === src) return;
    imgDone.set(img, src);
    img.setAttribute('data-igf-hold', '');
    const settle = () => {
      if (srcOf(img) !== src || !img.isConnected) return;
      const r = img.getBoundingClientRect();
      if (r.width > 0 && r.width < SMALL && r.height < SMALL) { img.removeAttribute('data-igf-hold'); img.removeAttribute('data-igf-foreign'); return; }
      const loaded = img.tagName !== 'IMG' || img.complete;
      if (!loaded && r.width < SMALL && r.height < SMALL) return; // not laid out yet: its size is known when it has loaded
      if (!img.hasAttribute('data-igf-foreign')) { img.setAttribute('data-igf-foreign', ''); stat('hidden-foreign'); }
    };
    requestAnimationFrame(settle);
    if (img.tagName === 'IMG' && !img.complete) { img.addEventListener('load', settle, { once: true }); img.addEventListener('error', settle, { once: true }); }
  }
  function handleImg(img) {
    if (CORE && CORE.inCreation(img)) return; // what the user posts is their own: never held or judged
    const src = srcOf(img);
    if (SITE === 'facebook' && F('fb.foreignPictures') && src && /^(https?:)?\/\//i.test(src) && !isMediaUrl(src) && !isOwnPage(src)) { handleForeign(img, src); return; }
    if (!F('pictures') && !F('revealing')) return; // neither picture judge is on for this page (the config)
    if (!src || !isMediaUrl(src) || imgDone.get(img) === src) return;
    imgDone.set(img, src);
    img.removeAttribute('data-igf-foreign');
    const unit = unitOf(img);
    releaseIfChanged(unit.closest ? unit.closest('[data-igf-for]') || unit : unit);
    if (gone(unit)) return;
    if (byHand.size) { const id = idOf(unit, img); if (id && byHand.has(id)) { hide(unit, 'image', 'by-hand'); return; } }
    if (checkText(unit)) return;
    // Judged before (the same picture in a new element): its verdict now, before the page is drawn.
    const k = known.get(keyOf(src));
    if (k) {
      if (k.flagged && SITE === 'instagram' && isAvatar(img)) { img.setAttribute('data-igf-avatar', k.why); img.removeAttribute('data-igf-hold'); return; }
      // Facebook: a small picture (an avatar, a reaction or emoji icon) is never judged, so a verdict cached for the same
      // address never takes the comment or post it sits in. Not laid out yet: decided once it has a size.
      if (k.flagged && SITE === 'facebook') {
        const r = img.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) { img.setAttribute('data-igf-hold', ''); afterSized(img, () => { imgDone.delete(img); img.removeAttribute('data-igf-hold'); handleImg(img); }); return; }
        if (r.width < SMALL && r.height < SMALL) { img.removeAttribute('data-igf-hold'); stat('small-kept'); return; }
      }
      if (k.flagged) { if (openedPost(unit)) hideMedia(img, k.why); else hide(unit, 'image', k.why); return; }
      if (flaggedFiles.has(fileOf(src)) && openedPost(unit)) { hideMedia(img, flaggedFiles.get(fileOf(src))); return; }
      img.removeAttribute('data-igf-hold');
      stat('cached-clean');
      return;
    }
    img.setAttribute('data-igf-hold', '');
    if (tune().holdShade > 0) shade(img);
    holdIn(unit, img);
    if (waitIO) waitIO.observe(img);
    const go = async () => {
      const r = img.getBoundingClientRect();
      // On search and Explore pages every picture is judged, small avatars too (only small ones are kept there).
      const small = /^\/explore(\/|$)/.test(location.pathname) ? 0 : SMALL;
      // Facebook (2026-12-15; Joe: "we still need to fix the chrome filter it's hiding comments"): a picture with no size
      // yet (its comment list still hidden, as when a post's dialog opens or the comments are re-sorted to Newest) is
      // not judged at its unknown size: a 16 px reaction icon or a 32 px avatar was judged as a photo, misread as
      // explicit, and took its comment. It stays held, and is measured and judged once it is laid out.
      // Instagram the same since 2026-12-15 (a post opened in its dialog lays its pictures out a moment after they are put
      // in): a picture is judged at the size it is shown, never at no size.
      // (one already taken out of the page again is not judged at all, as in the queue: if it is put back, it is asked for again)
      if (!img.isConnected) { imgDone.delete(img); img.removeAttribute('data-igf-hold'); state.dropped = (state.dropped || 0) + 1; return; }
      if (r.width === 0 && r.height === 0) { afterSized(img, go); return; }
      if ((img.tagName !== 'IMG' || img.complete) && r.width > 0 && r.width < small && r.height < small) { img.removeAttribute('data-igf-hold'); unshade(img); return; }
      const v = await judgeUrl(src, img);
      if (srcOf(img) !== src) { handleImg(img); return; } // changed meanwhile (a srcset's other size): the new one is judged on its own
      if (!img.isConnected) return;
      const u = unitOf(img);
      // An account's avatar (search results, lists, a profile's header): only the picture goes, the row stays, so the
      // person can still be found.
      if (v.flagged && SITE === 'instagram' && isAvatar(img)) { img.setAttribute('data-igf-avatar', v.why); img.removeAttribute('data-igf-hold'); unshade(img); stat('hidden-avatar'); return; }
      if (openedPost(u)) { const was = flaggedFiles.get(fileOf(src)); if (v.flagged || was) hideMedia(img, v.why && v.flagged ? v.why : was); else if (v.flagged === false) show(img); else retryMedia(img, src, 0); return; }
      if (v.flagged) hide(u, 'image', v.why);
      else if (v.flagged === false) show(img);
      else hide(u, 'checking', v.why);
    };
    if (img.tagName !== 'IMG') { requestAnimationFrame(go); return; } // a background: judged once laid out
    if (img.complete) { go(); return; }
    // Still loading. A picture whose box is already big enough to be judged is asked for now, while the page is still
    // loading it, so the answer is often there when the picture is (before, the question waited for the picture to
    // finish loading). A small or not yet laid out one waits for its size, as before.
    const r0 = img.getBoundingClientRect();
    const small0 = /^\/explore(\/|$)/.test(location.pathname) ? 0 : SMALL;
    if (r0.width > 0 && r0.height > 0 && (r0.width >= small0 || r0.height >= small0)) { go(); return; }
    img.addEventListener('load', go, { once: true }); img.addEventListener('error', go, { once: true });
  }

  // "Still checking": every held picture in the post is tried again; all clean shows it, one flagged hides it for good,
  // and after the last try it stays hidden as "could not be checked".
  const retries = new WeakMap();
  // Still not judged after the last quick try: it stays hidden (never shown unjudged), and is tried again every two
  // minutes while it is on the page, so a judge that was down or slow for a while does not leave every picture hidden
  // for good. Counted as late-*. The interval can be tuned in the rules data (judgeLateRetrySeconds); the laptop hands
  // it in as __igFilterLate.
  const LATE = () => g.__igFilterLate || (CFG.lateRetrySeconds || 120) * 1000;
  function later(unit) {
    setTimeout(async () => {
      if (!unit.isConnected || unit.getAttribute('data-igf-gone') !== 'unjudged') return;
      const imgs = [...(held.get(unit) || [])].filter((i) => i.isConnected && i.hasAttribute('data-igf-hold'));
      if (!imgs.length) return;
      let allClean = true;
      for (const img of imgs) {
        const v = await judgeUrl(srcOf(img), img);
        if (v.flagged) { hide(unit, 'image', v.why); stat('late-flagged'); return; }
        if (v.flagged === null) allClean = false;
      }
      if (!allClean) { stat('late-unjudged'); later(unit); return; }
      if (!pending(kindOf(unit)) || unit.hasAttribute('data-igx') || unit.hasAttribute('data-igx-media')) return; // hidden for good while this waited (a caption that loaded later): it stays
      unit.setAttribute('data-igf-gone', 'checking');
      for (const img of imgs) { if (img.tagName === 'VIDEO') img.removeAttribute('data-igf-hold'); else show(img); }
      restore(unit);
      stat('late-shown');
    }, LATE());
  }
  function retry(unit) {
    const n = retries.get(unit) || 0;
    // Still not judged: it stays exactly as it was while checked (its pictures held, its height kept), never shown and
    // never collapsed, so a verdict later either reveals it once or removes it once.
    if (n >= RETRY.length) { const vw = inViewer() && unit.hasAttribute('data-igf-slide-hold'), was = vw && onScreen(unit); unit.removeAttribute('data-igf-slide-hold'); if (vw) unit.setAttribute('data-igf-cover', ''); unit.setAttribute('data-igf-gone', 'unjudged'); state.removed++; if (vw) skipPast(unit, was); stat('hidden-' + (unit.getAttribute('data-igf-why') || 'unjudged')); if (!vw) later(unit); return; }
    retries.set(unit, n + 1);
    setTimeout(async () => {
      if (kindOf(unit) !== 'checking') return;
      if (!unit.isConnected) return;
      const imgs = [...(held.get(unit) || [])].filter((i) => i.isConnected && i.hasAttribute('data-igf-hold'));
      let allClean = imgs.length > 0, last = 'unjudged-none';
      for (const img of imgs) {
        const v = await judgeUrl(srcOf(img), img);
        if (v.flagged) { hide(unit, 'image', v.why); return; }
        if (v.flagged === null) { allClean = false; last = v.why; }
      }
      if (allClean) {
        for (const img of imgs) { if (img.tagName === 'VIDEO') img.removeAttribute('data-igf-hold'); else show(img); }
        restore(unit);
        for (const v of imgs) if (v.tagName === 'VIDEO') { try { v.muted = true; if (onScreen(unit)) v.play(); } catch {} } // it plays, where it was
        return;
      }
      unit.setAttribute('data-igf-why', last);
      retry(unit);
    }, RETRY[n]);
  }

  // ---- an opened post ---------------------------------------------------------------------------------------------
  // Joe, 2026-12-15: "the chrome instagram is showing the thumbnails but then blocking the picture. I need to be able to
  // open the picture if its available", then "its even blocking pictures with no people in them". A post opened on its
  // own page or in the dialog over a profile or the feed (the address is then the post's, /p/<id>/) is the design's post
  // surface: a flagged picture or video is blanked by itself, in place (docs/instagram-filter-design.md, "post"). Before,
  // one flagged picture anywhere in the opened post (a carousel's other slide, a small picture judged at no size while
  // the dialog opened, a verdict remembered for the post from the feed) blanked the whole post, the picture shown as its
  // thumbnail with it. Now each picture gets its own verdict, the same one its thumbnail got for the same picture, and
  // the post, its caption and comments stay. Unchanged: a flagged picture is never shown; one not judged yet stays held
  // by itself and is tried again; the caption and account rules still take the whole post; the feed, the grids (the
  // tiles behind the dialog too) and the reel and story viewers.
  const POST_ROUTE = /^\/(?:[A-Za-z0-9._]{1,30}\/)?(?:p|tv)\/[A-Za-z0-9_-]{5,}/;
  function openedPost(unit) {
    if (SITE !== 'instagram' || !CORE || !unit || inViewer() || !POST_ROUTE.test(location.pathname) || isTile(unit)) return false;
    if (unit.closest('[role="dialog"]')) return true;
    // the post in a dialog over the feed: the feed's own posts behind it stay as the feed has them
    for (const d of document.querySelectorAll('[role="dialog"]')) if (d.querySelector('img, video') && !CORE.inCreation(d)) return false;
    return true;
  }
  function hideMedia(el, why) {
    if (el.tagName === 'VIDEO') { try { el.muted = true; el.pause(); } catch {} }
    el.setAttribute('data-igf-hold', ''); // stays invisible even if the guard refuses the blank below
    if (el.hasAttribute('data-igx')) return;
    if (CORE.blank(el, why || 'image', 'media')) { state.removed++; stat('hidden-' + (why || 'image')); }
  }
  function retryMedia(el, src, n) {
    if (n === 0) stat('checking-opened');
    setTimeout(async () => {
      if (!el.isConnected || srcOf(el) !== src || el.hasAttribute('data-igx')) return;
      const v = await judgeUrl(src, el);
      if (!el.isConnected || srcOf(el) !== src) return;
      const was = flaggedFiles.get(fileOf(src));
      if (v.flagged || (was && v.flagged === false)) hideMedia(el, v.flagged ? v.why : was);
      else if (v.flagged === false) { if (el.tagName === 'VIDEO') el.removeAttribute('data-igf-hold'); else show(el); }
      else retryMedia(el, src, n + 1);
    }, n < RETRY.length ? RETRY[n] : LATE());
  }

  // ---- videos -------------------------------------------------------------------------------------------------------
  const vids = new Set();
  const vidState = new WeakMap();
  const passedVideos = new Set(); // poster keys of videos whose poster and first frame passed
  function frameData(v) {
    try {
      if (v.readyState < 2 || !v.videoWidth) return null;
      const c = document.createElement('canvas');
      const k = 224 / Math.max(v.videoWidth, v.videoHeight);
      c.width = Math.max(1, Math.round(v.videoWidth * k)); c.height = Math.max(1, Math.round(v.videoHeight * k));
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.8); // throws on a tainted (cross-origin) frame
    } catch { return null; }
  }
  async function judgeFrame(v, first) {
    const data = frameData(v);
    let verdict = null;
    if (data) verdict = await ask(() => BRIDGE.classifyData(data));
    else if (!first && BRIDGE.classifyRect && !v.hasAttribute('data-igf-hold')) {
      const r = v.getBoundingClientRect();
      if (r.width > 40 && r.height > 40 && r.bottom > 0 && r.top < innerHeight) verdict = await ask(() => BRIDGE.classifyRect({ x: r.left, y: r.top, width: r.width, height: r.height }));
    }
    if (verdict && verdict.flagged) { const u = unitOf(v); if (openedPost(u)) hideMedia(v, verdict.why); else hide(u, 'video', verdict.why); return 'flagged'; }
    return verdict && verdict.flagged === false ? 'ok' : 'none';
  }
  function handleVideo(v) {
    if (CORE && CORE.inCreation(v)) return; // what the user posts is their own: never held or judged
    if (vidState.has(v)) return;
    vidState.set(v, { last: 0 });
    vids.add(v);
    const unit = unitOf(v);
    if (gone(unit) || checkText(unit)) return;
    if (!F('pictures') && !F('revealing')) return; // neither picture judge is on for this page (the config)
    // The same video in a new element (a re-render, a scroll back): its poster judged clean and its first frame passed
    // before, so it is not held again (every video blinked out and back as the feed re-rendered). Its frames
    // are still checked while it plays.
    const pk = v.getAttribute('poster');
    if (pk && isMediaUrl(pk)) {
      const kp = known.get(keyOf(new URL(pk, location.href).href));
      if (kp && kp.flagged) { if (openedPost(unit)) hideMedia(v, kp.why); else hide(unit, 'video', kp.why); return; }
      if (kp && kp.flagged === false && passedVideos.has(keyOf(new URL(pk, location.href).href))) { stat('cached-clean'); return; }
    }
    // Held (invisible, muted) until its poster and first frame are judged, where the config's video.holdFirstFrame is on.
    const holdIt = F('video.holdFirstFrame');
    if (holdIt) v.setAttribute('data-igf-hold', '');
    const wasMuted = v.muted;
    if (holdIt) { try { v.muted = true; } catch {} } // no sound from a video not yet judged
    const release = () => { if (!gone(v)) { v.removeAttribute('data-igf-hold'); } };
    (async () => {
      const poster = v.getAttribute('poster');
      if (poster && isMediaUrl(poster)) {
        const pv = await judgeUrl(poster, v);
        if (pv.flagged) { const u = unitOf(v); if (openedPost(u)) hideMedia(v, pv.why); else hide(u, 'video', pv.why); return; }
        // Not judged yet: the reel waits as "still checking" (held, tried again), never shown unjudged.
        if (pv.flagged === null) { const u = unitOf(v); if (openedPost(u)) { v.setAttribute('data-igf-hold', ''); try { v.muted = true; } catch {} retryMedia(v, srcOf(v), 0); return; } holdIn(u, v); hide(u, 'checking', pv.why); return; }
      }
      if (!holdIt) return;
      // A first frame, drawn here while the video is still invisible (works when the frame is not cross-origin).
      const until = Date.now() + 4000;
      while (Date.now() < until && v.readyState < 2) await new Promise((r) => setTimeout(r, 150));
      const first = await judgeFrame(v, true);
      if (first === 'flagged') return;
      if (poster && isMediaUrl(poster)) { passedVideos.add(keyOf(new URL(poster, location.href).href)); if (passedVideos.size > 2000) passedVideos.delete(passedVideos.values().next().value); }
      release();
      if (!wasMuted && v.muted && !gone(v)) { try { v.muted = false; } catch {} }
    })();
  }
  // While playing: a frame every two seconds (drawn here, or from the screen through the bridge).
  setInterval(() => {
    if (!F('video.frames')) return; // frames while playing, where the config's video.frames is on
    for (const v of vids) {
      if (!v.isConnected) { vids.delete(v); continue; }
      if (gone(v) || v.paused || v.hasAttribute('data-igf-hold')) continue;
      const st = vidState.get(v);
      if (st.busy || Date.now() - st.last < FRAME_EVERY) continue;
      st.busy = true; st.last = Date.now();
      judgeFrame(v, false).finally(() => { st.busy = false; });
    }
  }, 500);



  // ---- hidden by hand ---------------------------------------------------------------------------------------------
  // The app's menu has a plain circle-slash; after it, the next picture or video tapped is hidden at once, the same
  // discreet way, and stays hidden on this device. A short record goes to the app (IGFilterBridge.report): the post or
  // media id, the two judges' scores, the rules that fired, the time and the surface. Never the picture, never an
  // address. No undo. One tap, or it lapses after 20 seconds (picking, below).
  const byHand = new Set();
  try { Promise.resolve(BRIDGE.byHand && BRIDGE.byHand()).then((ids) => { for (const id of ids || []) byHand.add(String(id)); recheckByHand(); }).catch(() => {}); } catch {}
  // Facebook's comments: each comment is its own [role="article"], and its time links to the post with ?comment_id=.
  // Read as a post id, one comment hidden for its picture, or the post hidden, gave every other comment of that post
  // the same id, so each one put in later was hidden "again" by id. A comment's id is its own comment id (a reply's,
  // its reply id); a post's id comes from its own links, never its comments'.
  const fbComment = (el) => !!el && el.matches && el.matches('[role="article"]')
    && (/^(comment|reply)\b/i.test(el.getAttribute('aria-label') || '') || !!(el.parentElement && el.parentElement.closest('[role="article"]')));
  const commentIdOf = (h) => { const m = h.match(/[?&]reply_comment_id=(\d+)/) || h.match(/[?&]comment_id=(\d+)/); return m ? m[1] : null; };
  function idOf(unit, el) {
    let links = [];
    if (unit && unit.matches && unit.matches('a[href]')) links.push(unit);
    if (unit && unit.querySelectorAll) links.push(...unit.querySelectorAll('a[href]'));
    if (SITE === 'facebook' && unit && unit.contains) {
      const own = (a) => { const x = a.closest('[role="article"]'); return !x || x === unit || !unit.contains(x) || !fbComment(x); };
      if (fbComment(unit)) {
        for (const a of links) { const c = own(a) && commentIdOf(a.getAttribute('href') || ''); if (c) return SITE + ':comment:' + c; }
        links = [];
      } else links = links.filter((a) => own(a) && !commentIdOf(a.getAttribute('href') || ''));
    }
    for (const a of links) {
      const h = a.getAttribute('href') || '';
      const m = h.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/) || h.match(/\/marketplace\/item\/(\d+)/) || h.match(/(?:story_fbid=|fbid=|\/posts\/|\/videos\/|\/reel\/)([\w-]{5,})/);
      if (m) return SITE + ':' + m[1];
    }
    const src = el && srcOf(el);
    const file = src && src.split('?')[0].split('/').pop();
    return file ? SITE + ':media:' + file.replace(/\.\w+$/, '').slice(0, 80) : null;
  }
  const surfaceOf = (unit) => {
    const p = location.pathname;
    if (/^\/explore/.test(p) || /^\/search/.test(p)) return 'search';
    if (/^\/stories/.test(p)) return 'story';
    if (/^\/(reels?|watch)\b/.test(p) || /\/reel\//.test(p)) return 'reel';
    if (onDirect()) return 'messages';
    if (unit && unit.tagName === 'A') return 'grid';
    if (/^\/(\?|$)/.test(p + location.search.slice(0, 1)) || p === '/') return 'feed';
    return unit && unit.matches && unit.matches('article, [role="article"]') ? 'feed' : 'profile';
  };
  function recheckByHand() {
    if (!byHand.size) return;
    for (const u of document.querySelectorAll(UNITS + ', img, video')) {
      const unit = u.tagName === 'IMG' || u.tagName === 'VIDEO' ? unitOf(u) : u;
      const id = idOf(unit, u.tagName === 'IMG' || u.tagName === 'VIDEO' ? u : null);
      if (id && byHand.has(id) && !kindOf(unit)) hide(unit, 'image', 'by-hand');
    }
  }
  // The picture under a tap: what the page shows there (Instagram lays a clear box over its pictures for its own taps,
  // so every element at the point is looked through), else any picture whose box holds the point.
  const PICKABLE = 'img, video, [style*="background-image"]';
  const bigEnough = (m) => { const r = m.getBoundingClientRect(); return r.width >= 40 && r.height >= 40; };
  function pickAt(x, y) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el.id === 'igf-pick' || el.id === 'igf-pick-tip') continue;
      if (el.closest('[data-igt-nav], nav, [role="navigation"]')) return null;
      if (el.matches(PICKABLE) && bigEnough(el)) return el;
    }
    let best = null, area = Infinity;
    for (const m of document.querySelectorAll(PICKABLE)) {
      const r = m.getBoundingClientRect();
      if (!(x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) || !bigEnough(m) || m.closest('[data-igt-nav], nav, [role="navigation"]')) continue;
      if (r.width * r.height < area) { area = r.width * r.height; best = m; } // the smallest: the slide, not the backdrop
    }
    return best;
  }
  function hideByHand(el) {
    const unit = unitOf(el);
    const id = idOf(unit, el);
    const src = srcOf(el);
    const scores = src ? scoresOf.get(keyOf(src)) || null : null;
    const text = textOf(unit);
    const rules = RULES.rules.filter((r) => { try { return r.kind === 'text' ? r.test(text) : r.kind === 'unit' ? r.test(unit, { path: location.pathname, site: SITE }) : false; } catch { return false; } }).map((r) => r.id);
    if (SITE === 'instagram' && RULES.account && RULES.account(text)) rules.push('account:' + RULES.account(text));
    if (id) byHand.add(id);
    if (SITE === 'instagram' && isAvatar(el)) { el.setAttribute('data-igf-avatar', 'by-hand'); el.removeAttribute('data-igf-hold'); stat('hidden-by-hand'); }
    else hide(unit, 'image', 'by-hand'); // counted as hidden-by-hand
    try { BRIDGE.report && BRIDGE.report({ id, site: SITE, surface: surfaceOf(unit), scores, rules, at: new Date().toISOString() }); } catch {}
  }
  // Picking: it waited for a click, and on Instagram a tap on a picture never becomes one (its double-tap-to-like and
  // story taps take the touch first), so nothing happened. Now, while picking, the page is covered by a faint layer
  // that says "Tap a picture to hide it", and every touch, pointer and mouse event is stopped at the window before
  // Instagram sees it (these listeners are the page's first, added at document start), so a tap in a story neither
  // closes nor advances it. The tap is read on touchend (or the click, with a mouse). The picture goes at once; the
  // layer says "Hidden", or "No picture there" if the tap was not on one, and picking ends. It lapses after 20 seconds.
  const TAP_EVENTS = ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'gesturestart', 'gesturechange', 'gestureend'];
  const swallow = (e) => { if (e.cancelable) e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  let pick = null; // { shield, tip, timer, done }
  function say(text, ms) {
    const tip = document.createElement('div');
    tip.id = 'igf-pick-tip';
    tip.textContent = text;
    (document.documentElement || document).appendChild(tip);
    setTimeout(() => tip.remove(), ms);
  }
  function endPick(message) {
    if (!pick) return;
    clearTimeout(pick.timer);
    pick.shield.remove();
    pick = null;
    // the touch's own leftovers (the mouse events WebKit makes after a touch) are still stopped for a moment
    afterPickUntil = Date.now() + 500;
    document.documentElement.removeAttribute('data-igf-picking');
    if (message) say(message, 1100);
  }
  let afterPickUntil = 0;
  function pickAtPoint(x, y) {
    const el = pickAt(x, y);
    if (!el) { endPick('No picture there'); return; }
    endPick('Hidden');
    try { hideByHand(el); } catch (e) { try { hide(unitOf(el), 'image', 'by-hand'); } catch {} }
  }
  function onPickEvent(e) {
    swallow(e);
    if (e.type === 'touchend') {
      const t = e.changedTouches && e.changedTouches[0];
      if (t && (!e.touches || e.touches.length === 0)) pickAtPoint(t.clientX, t.clientY);
    } else if (e.type === 'click') pickAtPoint(e.clientX, e.clientY);
  }
  function startPick() {
    if (pick) return;
    const root = document.documentElement;
    const shield = document.createElement('div');
    shield.id = 'igf-pick';
    const tip = document.createElement('div');
    tip.id = 'igf-pick-tip';
    tip.textContent = 'Tap a picture to hide it';
    shield.appendChild(tip);
    for (const ev of ['touchstart', 'touchmove']) shield.addEventListener(ev, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    root.appendChild(shield); // outside Instagram's own tree, so its re-renders leave it alone
    root.setAttribute('data-igf-picking', '');
    pick = { shield, timer: setTimeout(() => endPick(''), 20000) };
    // (Earlier, every playing video was paused and played again 400 ms later here, a visible stutter; videos now
    // just keep playing under the layer.)
  }
  document.addEventListener('igf-pick', startPick);
  // The two-finger tap that opens the app's menu: a touch with two or more fingers, and everything after it until every
  // finger is up, never reaches the page; the clicks and mouse events WebKit makes from it in the next moment are
  // stopped too.
  let multi = false, multiUntil = 0, pointers = 0;
  const onGuard = (e) => {
    if (pick && (e.isTrusted || e.type === 'click')) { onPickEvent(e); return; } // (a click from a script: the app's tests)
    if (!e.isTrusted) return; // the filter's own clicks (a hidden story's Next) and the page's go through
    const now = Date.now();
    const t = e.type;
    if (t === 'pointerdown') pointers++;
    if (t === 'touchstart' && e.touches && e.touches.length >= 2) multi = true;
    if (t === 'pointerdown' && e.pointerType === 'touch' && pointers >= 2) multi = true;
    if (multi || now < multiUntil || now < afterPickUntil) {
      swallow(e);
      if (t === 'touchend' || t === 'touchcancel') { if (!e.touches || e.touches.length === 0) { multi = false; multiUntil = now + 600; } }
    }
    if (t === 'pointerup' || t === 'pointercancel') pointers = Math.max(0, pointers - 1);
    if (t === 'touchend' && e.touches && e.touches.length === 0) pointers = 0;
  };
  // touchstart and touchmove are listened to passively, so scrolling never waits on this script (stopping them still
  // works; while picking, the layer's touch-action:none and its own listeners below keep the page from moving).
  for (const ev of TAP_EVENTS) addEventListener(ev, onGuard, { capture: true, passive: ev === 'touchstart' || ev === 'touchmove' });

  // ---- accounts by name and bio (Instagram) ----------------------------------------------------------------------
  // A row in search results, a follow list or a suggestion list whose username or name carries one of the terms
  // (rules.js account()) goes entirely. On a profile whose name or bio does, the header keeps only the name; the bio,
  // its link, the avatar and the posts, reels and tagged grids go.
  const RESERVED = /^(p|reel|reels|explore|direct|stories|accounts|tv|about|legal|developer|privacy|web|challenge|emails|session)$/;
  const profileOf = (href) => { const m = String(href || '').match(/^\/([A-Za-z0-9._]{1,30})\/?$/); return m && !RESERVED.test(m[1]) ? m[1] : null; };
  function isAvatar(img) {
    if (img.tagName !== 'IMG') return false;
    if (/profile picture/i.test(img.getAttribute('alt') || '')) return true;
    const a = img.closest('a[href]');
    const r = img.getBoundingClientRect();
    return !!a && !!profileOf(a.getAttribute('href')) && r.width > 0 && r.width <= 64;
  }
  // An element's text as its pieces joined by spaces (inline spans run together in innerText: "xo.bella🔞").
  function pieces(el, max = 1200) {
    const out = [], walk = document.createTreeWalker(el, 4);
    let n, len = 0;
    while ((n = walk.nextNode()) && len < max) {
      const t = n.data.trim();
      if (!t || (n.parentElement && n.parentElement.closest('[data-igf-bio]'))) continue;
      out.push(t); len += t.length + 1;
    }
    return out.join(' ');
  }
  const rowsSeen = new WeakMap();
  function checkAccountRows() {
    for (const a of document.querySelectorAll('a[href]')) {
      const who = profileOf(a.getAttribute('href'));
      if (!who || a.closest('article, header, [data-igt-nav], nav, [data-igf-gone], [role="tablist"], [role="tab"]')) continue; // (a profile's own tabs link to the profile: not a row)
      // The row: the largest box around this link that holds no other account.
      let row = a;
      for (let i = 0; i < 5 && row.parentElement && row.parentElement !== document.body; i++) {
        const others = [...row.parentElement.querySelectorAll('a[href]')].map((x) => profileOf(x.getAttribute('href'))).filter((x) => x && x !== who);
        if (others.length || row.parentElement.querySelector('input, [data-igt-nav], nav')) break;
        row = row.parentElement;
      }
      const text = who + ' ' + pieces(row, 300);
      if (rowsSeen.get(row) === text) continue;
      rowsSeen.set(row, text);
      const term = RULES.account(text);
      if (term && !(CORE && /^suggested account row/i.test(String(term)))) hide(row, 'text', 'account-name');
    }
  }
  let profileDone = '', flaggedPath = '';
  function checkProfile() {
    const root = document.documentElement;
    const m = location.pathname.match(/^\/([A-Za-z0-9._]{1,30})\/(reels\/|tagged\/)?$/);
    const who = m && !RESERVED.test(m[1]) ? m[1] : null;
    if (!who) { root.removeAttribute('data-igf-account'); profileDone = ''; flaggedPath = ''; return; }
    const header = document.querySelector('main header') || document.querySelector('header');
    if (!header) {
      // No header found (a layout this code does not know yet): the handle in the address still counts, so a profile
      // named with one of the terms loses its grids even when its header cannot be read (2026-12-16).
      if (flaggedPath === location.pathname || RULES.account(who) || RULES.account(who.replace(/[._]+/g, ' '))) {
        flaggedPath = location.pathname;
        if (!root.hasAttribute('data-igf-account')) stat('hidden-account-bio');
        root.setAttribute('data-igf-account', '');
      }
      return;
    }
    const text = who + ' ' + pieces(header);
    const key = location.pathname + '|' + text.length;
    if (profileDone === key) return;
    profileDone = key;
    // Once flagged, a profile stays flagged on that page (its header text shrinks as the bio goes).
    const kind = flaggedPath === location.pathname || RULES.account(text);
    if (!kind) { root.removeAttribute('data-igf-account'); return; }
    flaggedPath = location.pathname;
    if (!root.hasAttribute('data-igf-account')) stat('hidden-account-bio');
    root.setAttribute('data-igf-account', '');
    for (const img of header.querySelectorAll('img')) { img.setAttribute('data-igf-avatar', 'account'); img.removeAttribute('data-igf-hold'); }
    // The header keeps only the name: everything that is not the name's heading goes.
    const keep = (el) => {
      for (const c of [...el.children]) {
        if (c.matches('h1, h2')) continue;
        if (!c.querySelector('h1, h2')) { if (!CORE) c.setAttribute('data-igf-bio', ''); else if (c.hasAttribute('data-igx') || (!CORE.refusal(c, 'account', 'content') && CORE.blank(c, 'account', 'content'))) c.setAttribute('data-igf-bio', ''); else keep(c); continue; } // the avatar, the bio, its link, the counts
        keep(c);
      }
    };
    keep(header);
  }
  let accountsNow = () => {};
  if (SITE === 'instagram' && F('ig.accounts')) {
    let accRuns = 0, accTimer = 0;
    const accounts = accountsNow = () => {
      accTimer = 0;
      try { checkAccountRows(); checkProfile(); accRuns++; } catch (e) { accRuns = -1; }
      if (document.documentElement) document.documentElement.setAttribute('data-igf-acc', String(accRuns)); // for the tests
    };
    setInterval(accounts, 700);
    document.addEventListener('DOMContentLoaded', accounts, { once: true });
    new MutationObserver(() => { if (!accTimer) accTimer = setTimeout(accounts, 150); }).observe(document, { childList: true, subtree: true });
  }

  // ---- watching the page --------------------------------------------------------------------------------------------
  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.tagName === 'IMG') handleImg(root);
    else if (root.tagName === 'VIDEO') handleVideo(root);
    else if (root.style && root.style.backgroundImage) handleImg(root);
    if (!root.querySelectorAll) return;
    for (const img of root.querySelectorAll('img, [style*="background-image"]')) handleImg(img);
    for (const v of root.querySelectorAll('video')) handleVideo(v);
  }
  // What a post is, for the text and structure rules: Instagram's article or grid tile; Facebook's article, feed unit
  // or Marketplace tile.
  const UNITS = SITE === 'facebook' ? '[role="article"], [data-pagelet^="FeedUnit"], ' + FB_TILE : 'article, a[href*="/p/"], a[href*="/reel/"]';
  const textQueue = new Set();
  let textTimer = 0;
  function queueText(node) {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!el || (el.classList && el.classList.contains('igf-ph'))) return;
    const unit = el.closest(UNITS);
    if (unit) textQueue.add(unit);
    if (!textTimer) textTimer = setTimeout(() => { textTimer = 0; for (const u of textQueue) checkText(u); textQueue.clear(); }, 120);
  }
  // A post put in the page (new, or the same post again as a new element) is settled before the page is drawn: one
  // hidden before by its id is hidden again at once, and its words are read now rather than a moment later, so a post
  // the text rules take is never drawn and then taken out.
  function settle(n) {
    if (!n.querySelectorAll) return;
    const units = n.matches && n.matches(UNITS) ? [n] : [];
    for (const u of n.querySelectorAll(UNITS)) units.push(u);
    for (const u of units) {
      if (kindOf(u)) continue;
      // (an opened post is not hidden whole again for a picture: each of its pictures is judged on its own)
      if (goneById.size) { const id = idOf(u, null), was = id && goneById.get(id); if (was && !(openedPost(u) && (was[0] === 'image' || was[0] === 'video'))) { hide(u, was[0], was[1]); continue; } }
      try { checkText(u); } catch {}
    }
  }
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') {
        const t = m.target;
        if (t.tagName === 'IMG' || (m.attributeName === 'style' && t.style && t.style.backgroundImage)) handleImg(t);
        else if (t.tagName === 'VIDEO') {
          // A viewer's video element given the next reel or story: judged again from the start.
          if (inViewer() && vidState.has(t) && (m.attributeName === 'poster' || m.attributeName === 'src')) {
            const u = unitOf(t);
            releaseIfChanged(u.closest ? u.closest('[data-igf-for]') || u : u);
            vidState.delete(t);
          }
          handleVideo(t);
        }
        continue;
      }
      for (const n of m.addedNodes) { if (n.nodeType === 1) { settle(n); scan(n); queueText(n); } else if (n.nodeType === 3) queueText(n); }
      if (m.type === 'characterData') queueText(m.target);
    }
    if (!document.getElementById('igf-style')) addStyle();
  });
  mo.observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src', 'srcset', 'poster', 'style'] });
  // Instagram's feed held still (hold(), above): looked at whenever posts are put in or taken out, a picture finishes
  // loading (its post may grow), and on every scroll (which also notes the post now on screen).
  // ---- a jump of the page, told to the mini PC ----
  // On every page of Instagram (the feed, a profile's grid, a post), after hold() has had its turn: what is at the top
  // third of the screen is noted by where it is in the page. Found 60 px or more from there without a scroll, the page
  // moved under the user ("shift"); and a scroll of 700 px or more between two scroll events is not a finger ("leap").
  // Each sends one line of numbers (IGFilterBridge.diag, "diag:jump" in the mini PC's feed), at most 30 a page:
  //   k 1 shift, 2 leap;  s the page: 0 feed, 1 profile, 2 post, 3 search, 4 other;  d how far it shifted;  dy and dt
  //   the scroll since the last look and the ms it took;  y where the page is;  h the page's height;  vh the screen's;
  //   tch and tend ms since a touch began and ended;  act ms since the filter last collapsed or showed something;
  //   hld ms since hold() last scrolled, hpx how far;  n posts in the page;  g 1 on a grid the filter closed up;
  //   nat 1 if the browser says it anchors.  (-1: never.)  Nothing about what is on the page or why anything is hidden.
  const jump = { el: null, at: 0, y: 0, t: 0, n: 0 };
  let touchAt = 0, touchEndAt = 0;
  if (HOLD || CORE) {
    addEventListener('touchstart', () => { touchAt = performance.now(); }, { capture: true, passive: true });
    addEventListener('touchend', () => { touchEndAt = performance.now(); }, { capture: true, passive: true });
  }
  const since = (t, now) => (t ? Math.min(99999, Math.round(now - t)) : -1);
  const surfaceNo = () => { const p = location.pathname; return p === '/' ? 0 : /^\/explore(\/|$)/.test(p) ? 3 : /\/(p|reel|tv)\//.test(p) ? 2 : /^\/[A-Za-z0-9._]+\/?(reels\/?|tagged\/?)?$/.test(p) ? 1 : 4; };
  function watchJump(e) {
    if (inViewer() || (e && e.type === 'scroll' && e.target !== document)) return;
    const now = performance.now(), y = g.scrollY || 0;
    const dy = y - jump.y, dt = now - jump.t;
    let d = 0;
    if (jump.el && jump.el.isConnected) d = jump.el.getBoundingClientRect().top + y - jump.at;
    if (Math.abs(d - dy) < 2) d = 0; // something fixed to the screen, not the page
    const ours = heldAt && now - heldAt < 60 ? heldBy : 0; // hold()'s own scroll just now moved nothing on screen
    // Tiles sliding into a hidden tile's place are the grid closing up, as meant, not the page jumping.
    const closing = actedAt && now - actedAt < 250 && jump.el && jump.el.closest && jump.el.closest('[data-igf-rows], [data-igf-grid]');
    const shift = Math.abs(d) >= 60 && !closing, leap = Math.abs(dy - ours) >= 700 && dt < 150;
    if ((shift || leap) && jump.n < 30 && jump.t && BRIDGE.diag) {
      jump.n++;
      let nat = 0; try { nat = g.CSS && CSS.supports('overflow-anchor', 'auto') ? 1 : 0; } catch {}
      try {
        BRIDGE.diag('jump', { k: shift ? 1 : 2, s: surfaceNo(), d: Math.round(d), dy: Math.round(dy), dt: Math.round(dt), y: Math.round(y),
          h: Math.round(document.documentElement.scrollHeight), vh: innerHeight, tch: since(touchAt, now), tend: since(touchEndAt, now),
          act: since(actedAt, now), hld: since(heldAt, now), hpx: Math.round(heldBy), n: document.querySelectorAll(POST_SEL).length,
          g: document.querySelector('[data-igf-grid]') ? 1 : 0, nat });
      } catch {}
    }
    let el = null;
    try { el = document.elementFromPoint(innerWidth / 2, Math.min(220, innerHeight / 3)); } catch {}
    if (el && (el === document.documentElement || el === document.body || el.id === 'igf-pick' || el.id === 'igf-pick-tip')) el = null;
    jump.el = el; jump.at = el ? el.getBoundingClientRect().top + y : 0; jump.y = y; jump.t = now;
  }
  if (CORE) {
    // Nothing of ours changes a height now, so there is nothing to hold; a jump of Instagram's own is still told.
    new MutationObserver(() => watchJump()).observe(document, { childList: true, subtree: true });
    document.addEventListener('load', () => watchJump(), true);
    addEventListener('scroll', watchJump, { capture: true, passive: true });
    addEventListener('resize', () => watchJump(), { passive: true });
  }
  if (HOLD) {
    state.hold = hold; // ig-seen.js collapses posts too, and keeps the place through this
    const both = (e) => { hold(e); watchJump(e); };
    new MutationObserver(() => both()).observe(document, { childList: true, subtree: true });
    document.addEventListener('load', () => both(), true);
    addEventListener('scroll', both, { capture: true, passive: true });
    addEventListener('resize', () => both(), { passive: true });
  }
  // The first pass also judges the text already on the page (posts parsed before the observer saw them).
  const allUnits = () => document.querySelectorAll(UNITS);
  // "Filter done": data-igf-pass counts the whole-page passes finished (pictures sent to the judges, text and account
  // checks done). The first is at load; the app tests wait on it instead of on time.
  let passes = 0;
  const passDone = () => { passes++; if (document.documentElement) document.documentElement.setAttribute('data-igf-pass', String(passes)); };
  const start = () => {
    addStyle();
    scan(document.documentElement);
    for (const u of allUnits()) checkText(u);
    accountsNow();
    state.ready = true;
    passDone();
  };
  // Instagram builds its pages late; a second look catches text the observer batched away.
  setTimeout(() => { for (const u of allUnits()) checkText(u); accountsNow(); passDone(); }, 1500);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
});
