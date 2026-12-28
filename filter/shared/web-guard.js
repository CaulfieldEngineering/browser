// The guard on every other page of the Browser. Instagram and Facebook keep ig-filter.js, Reddit reddit-filter.js;
// every other page, in every frame (Instagram's and Facebook's embeds on other sites included), gets this:
//
//  1. Pictures. Every <img>, <picture>, SVG <image>, <input type=image>, <object>/<embed>, CSS picture (backgrounds,
//     ::before and ::after, list, border and mask pictures) and canvas of 150 px or more is invisible from the first
//     moment (a style sheet put in before the page has any element, plus the element's own style while it waits, so a
//     page's style cannot undo it), and shows only once both judges on the phone (nsfwjs and the revealing-clothing
//     judge, the Instagram filter's) have called it clean. A flagged picture stays blank where it is, its box kept: no
//     blur, no label, no reveal, no switch. One that could not be judged stays blank and is tried again (5, 20, 60 s,
//     then every two minutes). Exempt: pictures smaller than 48 px both ways in their own pixels (icons) and SVG
//     drawings that hold no picture. A picture turned upside down or colour-inverted by the page is not shown. The
//     pictures nearest the screen are judged first, as many at a time as the phone's judge has lanes, plus two.
//     Open shadow roots are watched the same way (a page-world helper keeps every shadow root open and says so).
//  2. Words. The text around a picture (alt, title, its link) with a suggestive or revealing-clothing term removes the
//     picture unjudged. A paragraph, list item, heading or cell with a plainly adult term is blanked in place. A page
//     whose address, title, description, rating label (RTA, rating=adult) or many blanked blocks say it is adult is
//     not shown at all: the app puts its calm "not shown" page over it. A page about swimwear, lingerie and the like is
//     judged on the stricter line.
//  3. Video. A video plays inline (never the phone's own full-screen player before it is judged), is invisible and
//     silent until its poster and a frame are judged, and has no picture in picture until then; while it plays a frame
//     is judged every two seconds (six after ten minutes), in the background too, and an explicit frame, or two
//     flagged frames in a row, take it off the page and stop it. Videos play only when tapped (the app sets that).
//
// Nothing is sent off the device: the bridge (bridge-ios.js on the iPhone, bridge-chrome.js in the laptop extension)
// asks the app or the extension, which fetches the picture itself and judges it on the device. The counts kept are
// numbers by reason (IGFilterBridge.stat), never an address or a picture.
// Settings: filter-config.js, "web" (the laptop's signed config may replace any key; its private lists, web-config.js
// WebFilterConfig, add skipped and blocked sites and fashion-page words).
//
// One guard for both. What differs by device is only in the bridges and in which features are on:
//  - The iPhone has no config gate, so every feature is on (FilterFeature is absent). The laptop's signed config says
//    which parts run there (filter-features.js): pictures and revealing (locked), pictures.hold,
//    pictures.unjudgedHidden, pictures.strictPages, pictures.altText, video.poster, video.holdFirstFrame, video.frames,
//    blockSites, and the guard's own parts web.text (adult words blanked), web.page (a plainly adult page not shown) and
//    web.canvas (canvases held until judged).
//  - The sites that have filters of their own come from the bridge (IGFilterBridge.ownSites), as they differ: the
//    iPhone has Reddit's, the laptop YouTube's where that feature is on.
(function () {
  // Read by hide-engine.js too, before the guard starts: the sites the filter never runs on (the device's skip list
  // and the laptop's private one), read at the moment of asking, so a config that arrives later counts.
  const g = globalThis;
  if (g.FilterSites) return;
  const onHost = (h, list) => list.some((d) => h === d || h.endsWith('.' + d));
  const lists = () => {
    const a = (g.IGFilterConfig && g.IGFilterConfig.web) || {}, b = g.WebFilterConfig || {};
    return { skip: [...(a.skipHosts || ['claude.ai']), ...(b.skipHosts || [])], block: [...(a.blockHosts || []), ...(b.blockHosts || [])] };
  };
  g.FilterSites = { onHost, skip: (h) => onHost(h, lists().skip), blocked: (h) => onHost(h, lists().block), lists };
})();
(function (run) { const G = globalThis.FilterGate; if (G && G.when) { if (!globalThis.__webGuardQueued) { globalThis.__webGuardQueued = true; G.when(run); } } else run(); })(function () {
  'use strict';
  const g = globalThis;
  if (g.__webGuard) return;
  if (!/^(https?|about|blob|data):$/.test(location.protocol)) return;
  // Where there is a config gate (the laptop), a part runs only where its feature is on; elsewhere (the iPhone) always.
  const F = (name) => { const f = g.FilterFeature; return typeof f !== 'function' || !!f(name); };
  if (!F('pictures') && !F('revealing')) return;
  const CFG = Object.assign({}, (g.IGFilterConfig && g.IGFilterConfig.web) || {});
  const PRIVATE = g.WebFilterConfig || {}; // the laptop's private lists (held folder), beside the shared settings
  if (PRIVATE.strict) CFG.strict = Object.fromEntries(Object.keys(Object.assign({}, CFG.strict || {}, PRIVATE.strict)).map((k) => [k, Math.min(...[CFG.strict && CFG.strict[k], PRIVATE.strict[k]].filter((x) => typeof x === 'number'))])); // the lower line wins
  const RULES = g.IGFilterRules || null;
  const B = g.IGFilterBridge;
  if (!B) return;
  const host = (location.hostname || '').toLowerCase().replace(/\.$/, '');
  const S = g.FilterSites, onHost = S.onHost;
  const top = (() => { try { return g.top === g.self; } catch { return false; } })();
  // The sites with filters of their own are left to them where they are the page itself; inside another site's page
  // (an embedded Instagram post on a blog) this guard runs, as their own filters do not.
  const OWN = (() => { try { const o = B.ownSites && B.ownSites(); if (Array.isArray(o)) return o; } catch {} return ['instagram.com', 'facebook.com', 'messenger.com', 'reddit.com']; })();
  const topHost = (() => { try { const a = location.ancestorOrigins; return a && a.length ? new URL(a[a.length - 1]).hostname.toLowerCase() : host; } catch { return host; } })();
  const skip = S.lists().skip.filter((d) => !OWN.includes(d));
  if (host && onHost(host, skip)) return;
  // where the bridge says so (the laptop, whose guard came to frames in 1.7.0), a frame inside a skipped site's page
  // (a work tool's own frames on another address) is left alone with its page
  if (!top && B.frameFollowsTop && topHost && onHost(topHost, skip)) return;
  if (host && onHost(host, OWN) && (top || onHost(topHost, OWN))) return;
  const state = { judged: 0, hidden: 0, failed: 0, shown: 0, text: 0, page: false };
  g.__webGuard = state;
  const stat = (n, times) => { try { B.stat && B.stat(n, times); } catch {} };
  // The log of what could not be judged: a picture is one 'web-unjudged' per page load, however often it is asked about
  // again. Its later tries are counted apart, 'web-unjudged-retry', and sent as one number after a minute and a half,
  // then at twice the wait each time, so a page left open does not write a line every two minutes. Counting only:
  // nothing here decides what is held, asked again or shown.
  const noted = new Set();
  let tries = 0, triesWait = (CFG.tallySeconds || 90) * 1000, triesTimer = 0;
  const unjudged = (what) => {
    const key = what.length > 400 ? what.length + what.slice(0, 60) + what.slice(-200) : what;
    if (!noted.has(key)) { noted.add(key); stat('web-unjudged'); return; }
    tries++;
    if (!triesTimer) triesTimer = setTimeout(() => { const n = tries; tries = 0; triesTimer = 0; triesWait *= 2; stat('web-unjudged-retry', n); }, triesWait);
  };
  const work = () => { try { return !!(RULES && RULES.work && RULES.work.on(location.href)); } catch { return false; } };
  // The parts that differ by device (see the top of this file), read once.
  const ON = {
    hold: F('pictures.hold'), unjudgedHidden: F('pictures.unjudgedHidden'), strictPages: F('pictures.strictPages'), altText: F('pictures.altText'),
    pictures: F('pictures'), revealing: F('revealing'), poster: F('video.poster'), holdVideo: F('video.holdFirstFrame'), frames: F('video.frames'),
    text: F('web.text'), page: F('web.page'), canvas: F('web.canvas'), blockSites: F('blockSites'),
  };

  const SMALL = CFG.smallPx || 48;
  const CANVAS = CFG.canvasPx || 150;
  const RETRY = g.__webGuardRetry || (CFG.retrySeconds || [5, 20, 60]).map((x) => x * 1000);
  const LATE = (g.__webGuardLate || (CFG.lateRetrySeconds || 120)) * 1000;
  const STRICT = CFG.strict || { explicit: 0.2, sexy: 0.3, combined: 0.45 };
  const BASE = (RULES && RULES.thresholds) || { explicit: 0.3, sexy: 0.45, combined: 0.6 };
  const REVEALING = (RULES && RULES.revealing) || 0.6;
  const V = Object.assign({ everySeconds: 2, longEverySeconds: 6, longAfterSeconds: 600, consecutive: 2, explicit: 0.4, sexy: 0.6, combined: 0.75, revealing: 0.75 }, CFG.video || {});
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s_-]?');
  const termRe = (list) => (list && list.length ? new RegExp('(^|[^\\p{L}\\p{N}])(' + list.map(esc).join('|') + ')(?=$|[^\\p{L}\\p{N}])', 'iu') : null);
  // General words are in filter-config.js; the names of sites come from the app (SiteLists.swift), as this repo is public.
  const NAMES = g.IGFilterSiteNames || {};
  const termsOf = (key, floor) => [...(CFG[key] || floor), ...(NAMES[key] || [])];
  const RISKY_WORDS = termRe(termsOf('riskyPage', ['lingerie', 'swimwear', 'bikini']));
  const RISKY_PRIVATE = (() => { try { return PRIVATE.riskyPage ? new RegExp(PRIVATE.riskyPage, 'i') : null; } catch { return null; } })();
  const RISKY = { test: (t) => !!((RISKY_WORDS && RISKY_WORDS.test(t)) || (RISKY_PRIVATE && RISKY_PRIVATE.test(t))) };
  const PAGE = termRe(termsOf('pageTerms', ['porn', 'nsfw', 'hentai']));
  const TEXT = termRe(termsOf('textTerms', ['porn', 'nsfw', 'hentai']));
  const HOSTWORDS = new Set(termsOf('hostWords', ['porn', 'xxx', 'sex', 'nsfw', 'hentai']));

  // ---- the style: everything that can show a picture is invisible until judged ---------------------------------------
  const CSS = [
    // held until judged (pictures.hold; off: a picture shows while it is judged and goes if it is flagged)
    ON.hold ? 'img:not([data-wg-ok]),input[type="image"]:not([data-wg-ok]),svg image:not([data-wg-ok]),object:not([data-wg-ok]),embed:not([data-wg-ok])' + (ON.canvas ? ',canvas:not([data-wg-ok])' : '') + '{visibility:hidden !important;opacity:0 !important}' : '',
    // a video stays tappable (its own controls, a player's tap) while invisible and silent; it shows once judged
    ON.holdVideo ? 'video:not([data-wg-ok]){opacity:0 !important}' : '',
    ON.hold ? '[data-wg-bg]{background-image:none !important;list-style-image:none !important;border-image-source:none !important;mask-image:none !important;-webkit-mask-image:none !important}' : '',
    ON.hold ? '[data-wg-pseudo]::before,[data-wg-pseudo]::after{content:none !important;background-image:none !important}' : '',
    '[data-wg-gone]{visibility:hidden !important;opacity:0 !important;background-image:none !important}',
    '[data-wg-gone]::before,[data-wg-gone]::after{content:none !important;background-image:none !important}',
    '[data-wg-text]{visibility:hidden !important}',
    'html[data-wg-page] body{display:none !important}html[data-wg-page]{background:#141518 !important}',
  ].filter(Boolean).join('\n');
  const roots = new Set(); // the document and every shadow root the guard watches
  function styleIn(root) {
    // root: a document or a shadow root. Kept present, enabled and whole (checked on every change and every second).
    const parent = root.nodeType === 9 ? (root.head || root.documentElement) : root;
    if (!parent) return false;
    let s = root.getElementById ? root.getElementById('wg-style') : root.querySelector('#wg-style');
    if (s && s.isConnected && !s.disabled && s.textContent === CSS && !s.media && (!s.sheet || !s.sheet.disabled)) return true;
    if (s) { try { s.remove(); } catch {} }
    s = document.createElement('style'); s.id = 'wg-style'; s.textContent = CSS;
    parent.appendChild(s);
    return true;
  }
  const addStyle = () => styleIn(document);

  // The element's own style while it waits or is gone (a page's inline !important, or a policy that refuses style
  // sheets, cannot then show it). What the page had there is put back when it shows: the latest value the page wrote,
  // not only the one from before the wait. A page that reveals its own picture by writing visibility:visible over a
  // class that hides it (a shop's main product photo) would otherwise get its old empty value back and stay blank
  // after the picture was judged clean. While it waits, every page write is still overruled at once (below).
  const saved = new WeakMap();
  const OURS = [['visibility', 'hidden'], ['opacity', '0']];
  const pinsProp = (el, p) => p !== 'visibility' || el.tagName !== 'VIDEO';
  const isOurs = (el, p, v) => el.style.getPropertyValue(p) === v && el.style.getPropertyPriority(p) === 'important';
  function pin(el) {
    if (!el.style) return;
    let was = saved.get(el);
    const first = !was;
    if (first) { was = new Map(); saved.set(el, was); }
    for (const [p, v] of OURS) {
      if (!pinsProp(el, p)) continue;
      if (isOurs(el, p, v)) { if (first) was.set(p, [v, 'important']); continue; }
      was.set(p, [el.style.getPropertyValue(p), el.style.getPropertyPriority(p)]); // the page's own, first or since
      el.style.setProperty(p, v, 'important');
    }
  }
  function unpin(el) {
    const was = saved.get(el);
    if (!was || !el.style) return;
    saved.delete(el);
    for (const [p, v] of OURS) {
      if (!pinsProp(el, p) || !isOurs(el, p, v)) continue; // the page wrote its own since: left as the page has it
      const [pv, pr] = was.get(p) || ['', ''];
      if (pv) el.style.setProperty(p, pv, pr); else el.style.removeProperty(p);
    }
  }
  const pinned = (el) => saved.has(el);

  // ---- the page as a whole ---------------------------------------------------------------------------------------------
  const RTA = /RTA-5042-1996-1400-1577-RTA/i;
  function hostAdult() {
    if (!host) return false;
    const tokens = host.split(/[.-]/);
    return tokens.some((t) => HOSTWORDS.has(t) || /^(porn|xxx|hentai|nsfw|nude|sexy)/.test(t));
  }
  function metaText() {
    const out = [];
    for (const m of document.querySelectorAll('meta[name="description"],meta[property="og:description"],meta[property="og:title"],meta[name="keywords"],meta[name="twitter:title"]')) out.push(m.getAttribute('content') || '');
    return out.join(' ').slice(0, 2000);
  }
  function ratedAdult() {
    for (const m of document.querySelectorAll('meta[name="rating" i],meta[name="RATING"],meta[http-equiv="pics-label" i],meta[name="age-rating" i]')) {
      const c = m.getAttribute('content') || '';
      if (RTA.test(c) || /\b(adult|mature|restricted|18\+?|x)\b/i.test(c) && !/\bgeneral\b/i.test(c)) return true;
    }
    for (const m of document.querySelectorAll('meta[content*="RTA-5042"]')) if (RTA.test(m.getAttribute('content') || '')) return true;
    return false;
  }
  const ROUTER = /^(192\.168\.\d{1,3}\.(1|254)|10\.0\.(0|1)\.(1|138|254)|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.1|routerlogin\.(net|com)|tplinkwifi\.net|tplinklogin\.net|myrouter\.local|router\.asus\.com|www\.routerlogin\.(net|com)|192\.168\.\d{1,3}\.1:\d+|mywifiext\.net|orbilogin\.(com|net)|amplifi\.lan|unifi|eero\.com\/setup|setup\.ui\.com|linksyssmartwifi\.com|myfiosgateway\.com|routerlogin|gateway\.home|home\.network|dlinkrouter\.local|fritz\.box|speedport\.ip|my\.firewall)$/i;
  const LINKPAGE = /(^|\.)(linktr\.ee|beacons\.ai|beacons\.page|allmylinks\.com|getallmylinks\.com|linkin\.bio|lnk\.bio|linkr\.bio|hoo\.be|snipfeed\.co|msha\.ke|campsite\.bio|tap\.bio|solo\.to|bio\.link|bio\.site|direct\.me|linkbio\.co|many\.link|withkoji\.com|koji\.to|fanfix\.io|linkme\.bio|lynx\.bio|carrd\.co|stan\.store|throne\.com|throne\.me)$/i;
  function searchWords() {
    try {
      const u = new URL(location.href);
      for (const k of ['q', 'p', 'query', 'text', 'search_query', 'k', 'keyword', 'keywords', 'search', 'searchTerm', 'term', 'wd'])
        { const v = u.searchParams.get(k); if (v && v.trim()) return v.replace(/[+_]+/g, ' ').trim(); }
    } catch {}
    return '';
  }
  let strictPage = false;
  function readPage() {
    const title = document.title || '';
    const meta = metaText();
    if (ON.strictPages && (RISKY.test(location.href.replace(/[\/_.?=&-]+/g, ' ')) || RISKY.test(title) || RISKY.test(meta))) strictPage = true;
    if (ON.blockSites && host && S.blocked(host)) return 'site';
    // A router's own admin page (where the DNS filter could be changed): the usual gateway addresses and the makers'
    // setup names (the live review of 2026-12-17 saw repeated tries right after the blocks). Kept closed, always.
    if (ROUTER.test(host)) return 'site';
    // A link-in-bio page (the usual way from a creator's name to her paid pages; the live review of 2026-12-17, 12:09 PM).
    if (LINKPAGE.test(host)) return 'site';
    // A search, on any site, whose words (in the address) hold a named word or the filter's text terms: on every
    // device, whole-page blocks on or off (2026-12-17: such searches opened on the laptop's image tab).
    if (!work() && RULES && searchWords() && (RULES.namedWord(searchWords()) || RULES.first('text', searchWords()))) return 'title';
    if (work() || !ON.page) return null;
    if (hostAdult()) return 'host';
    if (ratedAdult()) return 'rating';
    if (PAGE && (PAGE.test(title) || PAGE.test(meta))) return 'title';
    // a search results page (its address carries the query) whose title has one of the words he named (2026-12-16)
    if (RULES && RULES.namedWord && /[?&](q|p|query|text|search_query)=/.test(location.search) && RULES.namedWord(title)) return 'title';
    // a suggestive word and a revealing-clothing word together in the title ("sexy lingerie")
    if (RULES && RULES.first('text', title) && RISKY.test(title) && /sexy|hot|babe|thirst|seductive|sensual|naughty|spicy/i.test(title)) return 'title';
    return null;
  }
  function blockPage(why) {
    if (state.page) return;
    state.page = true;
    stat('web-page-' + why);
    const root = document.documentElement;
    if (root) root.setAttribute('data-wg-page', why);
    if (document.body) document.body.style.setProperty('display', 'none', 'important');
    if (top) { try { B.blockPage && B.blockPage(why); } catch {} }
    for (const v of document.querySelectorAll('video,audio')) { try { v.pause(); v.muted = true; } catch {} }
  }
  function checkPage() { if (state.page) return; const why = readPage(); if (why) blockPage(why); }

  // ---- judging, nearest the screen first ---------------------------------------------------------------------------
  const lineFor = () => (strictPage ? STRICT : BASE);
  // Which line a picture crossed ('explicit', 'sexy', 'combined', 'revealing', 'one-judge'), or null.
  function crossed(s) {
    if (!s) return null;
    if (!('Revealing' in s)) return ON.revealing && ON.unjudgedHidden ? 'one-judge' : null; // only one judge answered: not a verdict, not shown
    const t = lineFor(), ex = (s.Porn || 0) + (s.Hentai || 0);
    if (ON.pictures) { if (ex >= t.explicit) return 'explicit'; if ((s.Sexy || 0) >= t.sexy) return 'sexy'; if (ex + (s.Sexy || 0) >= t.combined) return 'combined'; }
    if (ON.revealing && (s.Revealing || 0) >= REVEALING) return 'revealing';
    return null;
  }
  const flagged = (s) => !!crossed(s);
  function frameFlagged(s) {
    if (!s) return false;
    const ex = (s.Porn || 0) + (s.Hentai || 0);
    return ex >= V.explicit || (s.Sexy || 0) >= V.sexy || ex + (s.Sexy || 0) >= V.combined || (s.Revealing || 0) >= V.revealing;
  }
  const explicitFrame = (s) => !!s && (s.Porn || 0) + (s.Hentai || 0) >= BASE.explicit;
  const CLEAN = Object.freeze({ Neutral: 1, Drawing: 0, Hentai: 0, Porn: 0, Sexy: 0, Revealing: 0 });
  const good = (s) => s && !s._error && typeof s === 'object' && ('Neutral' in s || 'Porn' in s);
  let width = 1; try { B.width && B.width().then((n) => { width = Math.max(1, Math.min(4, n | 0)); pump(); }); } catch {}
  const waiting = []; let flying = 0;
  const known = new Map(); // what -> scores (this page)
  function distance(el) {
    try {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return 1e9;
      if (r.bottom >= 0 && r.top <= innerHeight) return 0;
      return r.top > innerHeight ? r.top - innerHeight : -r.bottom;
    } catch { return 1e9; }
  }
  function pump() {
    while (flying < width + 2 && waiting.length) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < waiting.length; i++) {
        if (!waiting[i].el.isConnected) { waiting.splice(i, 1)[0].done(null); i--; continue; }
        const d = distance(waiting[i].el);
        if (d < bd) { bd = d; best = i; }
      }
      if (!waiting.length) break;
      const job = waiting.splice(best, 1)[0];
      flying++;
      Promise.resolve().then(job.run).then(job.done, () => job.done(null)).finally(() => { flying--; pump(); });
    }
  }
  function hash(str) { let h1 = 0x811c9dc5, h2 = 0; for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = (h2 * 31 + c) | 0; } return str.length + '.' + (h1 >>> 0).toString(36) + '.' + (h2 >>> 0).toString(36); }
  /** Asks for scores of a picture by address (fetched and judged by the app) or by data (drawn here). */
  function ask(el, kind, value) {
    const key = kind === 'url' ? 'url:' + value.slice(0, 2000) : 'data:' + hash(value);
    if (known.has(key)) return Promise.resolve(known.get(key));
    return new Promise((resolve) => {
      waiting.push({
        el,
        run: () => (kind === 'url' ? (B.classifyWeb ? B.classifyWeb(value, location.href) : B.classifyUrl(value)) : B.classifyData(value)),
        // the app found an SVG drawing with no picture in it, or a picture smaller than 48 px both ways: shown
        done: (s) => { if (s && (s._ok === 'svg' || s._ok === 'icon')) { known.set(key, CLEAN); resolve(CLEAN); return; } if (good(s)) { known.set(key, s); state.judged++; resolve(s); } else { state.failed++; resolve(null); } },
      });
      pump();
    });
  }

  // ---- a picture -------------------------------------------------------------------------------------------------
  // An SVG written into the page as data is read here: one that carries a picture of its own (an <image>, a foreign
  // object, a data picture) is not a drawing. An SVG by address is the app's to tell (it reads the file, not the name).
  function plainSvgData(src) {
    if (!/^data:image\/svg/i.test(src)) return false;
    let text = '';
    try { const i = src.indexOf(','); const body = src.slice(i + 1); text = /;base64/i.test(src.slice(0, i)) ? atob(body) : decodeURIComponent(body); } catch { return false; }
    return !/<\s*(image|feimage|foreignobject|use)\b|data:image\/(?!svg)|\.(jpe?g|png|webp|gif|avif|heic)\b/i.test(text);
  }
  // Small in its own pixels only: a large picture drawn small is still judged (a mosaic of large pictures shown as
  // small tiles is not a way around it).
  const small = (el) => { const nw = el.naturalWidth || 0, nh = el.naturalHeight || 0; return nw > 0 && nh > 0 && nw < SMALL && nh < SMALL; };
  // A picture the page turns over or inverts (to fool the judge) is not shown.
  function twisted(el) {
    try {
      const cs = getComputedStyle(el);
      if (/invert\(\s*(0?\.[5-9]|1|[5-9]\d%|100%)|hue-rotate/i.test(cs.filter || '')) return true;
      const t = cs.transform || 'none';
      if (t === 'none') return false;
      const m = /matrix\(([^)]+)\)/.exec(t);
      if (!m) return /matrix3d/.test(t);
      const [a, b, c, d] = m[1].split(',').map(Number);
      return a < 0 || d < 0 || Math.abs(b) > Math.abs(a) || Math.abs(c) > Math.abs(d);
    } catch { return false; }
  }
  const okSet = new WeakSet(); // what this guard itself let show (a page setting the attribute does not count)
  function show(el) {
    if (el.hasAttribute('data-wg-gone')) return;
    if (twisted(el)) { stat('web-twisted'); return; }
    el.removeAttribute('data-wg-bg'); el.removeAttribute('data-wg-pseudo');
    okSet.add(el);
    el.setAttribute('data-wg-ok', '');
    unpin(el);
  }
  function hold(el) {
    okSet.delete(el); el.removeAttribute('data-wg-ok');
    const held = el.tagName === 'VIDEO' ? ON.holdVideo : el.tagName === 'CANVAS' ? ON.canvas && ON.hold : ON.hold;
    if (held && /^(IMG|INPUT|CANVAS|OBJECT|EMBED|VIDEO|image|IMAGE)$/.test(el.tagName)) pin(el);
  }
  // A picture the judges flagged: gone, and its scores to the device's filter log where it keeps one (numbers only).
  function goneFor(el, why, s) {
    if (!el.hasAttribute('data-wg-gone') && s) { try { B.scored && B.scored(why + ':' + crossed(s), s); } catch {} }
    gone(el, why);
  }
  function gone(el, why) {
    if (el.hasAttribute('data-wg-gone')) return;
    el.setAttribute('data-wg-gone', why);
    okSet.delete(el); el.removeAttribute('data-wg-ok');
    pin(el);
    state.hidden++; stat('web-hidden-' + why);
    if (el.tagName === 'VIDEO') { try { el.pause(); el.muted = true; } catch {} }
  }
  // The link's words, leaving out what is inside display:none (a site's "NSFW content?" confirm box, kept in every
  // shop card and never shown on an ordinary one; 2026-12-15, the false-positive check). Words only hidden from view
  // (visibility, opacity, or blanked by this guard) still count. The picture itself is still judged by both judges.
  const linkWords = (a) => {
    let t = '';
    try {
      const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n && t.length < 300; n = w.nextNode()) { const p = n.parentElement; if (p && p !== a && !p.getClientRects().length && getComputedStyle(p).display !== 'contents') continue; t += n.data + ' '; }
    } catch { t = a.textContent || ''; }
    return t.slice(0, 300);
  };
  const words = (el) => {
    const a = el.closest && el.closest('a');
    return [el.getAttribute('alt'), el.getAttribute('title'), el.getAttribute('aria-label'), a && a.getAttribute('aria-label'), a && a.getAttribute('title'), a && linkWords(a)].filter(Boolean).join(' ');
  };
  // The words around a picture: the suggestive and revealing-clothing words and the adult terms (pictures.altText), and
  // the rules that are on for this page whatever that says (the laptop config's own text rules).
  const textFlagged = (t) => !!(t && ((RULES && RULES.first('text', t)) || (ON.altText && ((RULES && RULES.firstAny && RULES.firstAny('text', t)) || (TEXT && TEXT.test(t))))));
  function drawn(el) {
    try {
      const w = el.videoWidth || el.naturalWidth || el.width, h = el.videoHeight || el.naturalHeight || el.height;
      if (!w || !h) return '';
      const k = Math.min(1, 448 / Math.max(w, h)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      const x = c.getContext('2d');
      x.drawImage(el, 0, 0, c.width, c.height);
      // a frame that came out black or empty (a stream the page cannot read, a canvas not drawn yet) is not a picture
      const px = x.getImageData(0, 0, c.width, c.height).data;
      let hi = 0;
      for (let i = 0; i < px.length; i += 4 * 37) if (px[i + 3] > 8) hi = Math.max(hi, px[i], px[i + 1], px[i + 2]);
      if (hi < 10) return '';
      return c.toDataURL('image/jpeg', 0.8);
    } catch { return ''; }
  }
  const pictureSrc = (el) => {
    if (el.tagName === 'IMG' || el.tagName === 'INPUT') return el.currentSrc || el.src || el.getAttribute('src') || '';
    if (el.tagName === 'image' || el.tagName === 'IMAGE') { const h = el.getAttribute('href') || el.getAttribute('xlink:href') || ''; try { return h ? new URL(h, location.href).href : ''; } catch { return h; } }
    if (el.tagName === 'OBJECT') return el.data || '';
    if (el.tagName === 'EMBED') return el.src || '';
    return '';
  };
  const seen = new WeakMap();
  async function judgeOnce(el, src) {
    if (/^https?:/i.test(src)) return ask(el, 'url', src);
    if (/^(data:image\/|blob:)/i.test(src)) {
      if (el.tagName === 'IMG' && !el.complete) await new Promise((r) => { el.addEventListener('load', r, { once: true }); el.addEventListener('error', r, { once: true }); });
      const d = drawn(el);
      return d ? ask(el, 'data', d) : null;
    }
    return null;
  }
  function retry(el, src, n, judgeIt) {
    setTimeout(async () => {
      if (!el.isConnected || seen.get(el) !== src || okSet.has(el) || el.hasAttribute('data-wg-gone')) return;
      const s = await judgeIt();
      if (seen.get(el) !== src) return;
      if (!s) { unjudged(src); retry(el, src, n + 1, judgeIt); return; }
      if (flagged(s)) goneFor(el, 'image', s); else { show(el); stat('web-late-shown'); }
    }, n < RETRY.length ? RETRY[n] : LATE);
  }
  const pending = new WeakSet();
  function handlePicture(el, changed) {
    if (changed) { seen.delete(el); hold(el); }
    if (el.tagName === 'IMG' && !el.complete) {
      // not loaded yet: invisible, and looked at once it has loaded (whatever it then shows)
      hold(el);
      if (!pending.has(el)) {
        pending.add(el);
        const then = () => { pending.delete(el); seen.delete(el); handlePicture(el); };
        el.addEventListener('load', then, { once: true });
        el.addEventListener('error', then, { once: true });
      }
      return;
    }
    if (el.tagName === 'IMG' && el.complete && !el.naturalWidth && el.getAttribute('src')) { seen.set(el, pictureSrc(el)); return show(el); } // broken: nothing to show
    const src = pictureSrc(el);
    if (seen.get(el) === src) return;
    seen.set(el, src);
    hold(el);
    if (el.hasAttribute('data-wg-gone')) return;
    if (el.tagName === 'OBJECT' || el.tagName === 'EMBED') {
      // a picture or film in an object or embed cannot be judged here: never shown (rare on the modern web)
      const type = (el.getAttribute('type') || '').toLowerCase();
      if (/pdf/.test(type) || /\.pdf([?#]|$)/i.test(src)) return show(el);
      // an empty object (about:blank, as site builders put behind every page to hear it resize; 2026-12-15, the
      // false-positive check) holds nothing to show: guarded as a frame is. Only an empty one: the type attribute is
      // only a hint, so an object with any address stays off.
      const data = (el.getAttribute('data') || '').trim();
      if (el.tagName === 'OBJECT' && (!data || /^about:blank$/i.test(data)) && (!type || /^text\/html\b/.test(type))) { guardFrame(el); el.addEventListener('load', () => guardFrame(el)); return show(el); }
      return gone(el, 'object');
    }
    if (!src) return; // no picture yet: stays invisible until it has one
    if (textFlagged(words(el))) return gone(el, 'text');
    if (plainSvgData(src)) return show(el);
    (async () => {
      if (small(el)) return show(el);
      const s = await judgeOnce(el, src);
      if (seen.get(el) !== src) return;
      if (!s) { unjudged(src); if (!ON.unjudgedHidden) show(el); else retry(el, src, 0, () => judgeOnce(el, src)); return; } // not judged: stays hidden and is tried again (pictures.unjudgedHidden)
      if (flagged(s)) goneFor(el, 'image', s); else { show(el); state.shown++; }
    })();
  }

  // ---- CSS pictures: backgrounds, list, border and mask pictures, and ::before / ::after ----------------------------
  const URLS_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
  const urlsOf = (...values) => {
    const out = [];
    for (const v of values) { if (!v || v === 'none') continue; for (const m of v.matchAll(URLS_RE)) { try { out.push(new URL(m[2], location.href).href); } catch {} } }
    return out;
  };
  const cssSeen = new WeakMap();
  function cssPictures(el, cs) {
    const own = urlsOf(cs.backgroundImage, cs.listStyleImage, cs.borderImageSource, cs.maskImage || cs.webkitMaskImage);
    let pseudo = [];
    for (const which of ['::before', '::after']) {
      try { const p = getComputedStyle(el, which); if (p.content && p.content !== 'none' && p.content !== 'normal' || p.backgroundImage !== 'none') pseudo = pseudo.concat(urlsOf(p.content, p.backgroundImage)); } catch {}
    }
    return { own, pseudo };
  }
  function handleCss(el, cs) {
    if (el.hasAttribute('data-wg-gone')) return;
    let found;
    // The hold itself hides what is read here: it is lifted for the reading and put back in the same moment (nothing
    // is drawn in between).
    const held = [el.hasAttribute('data-wg-bg'), el.hasAttribute('data-wg-pseudo')];
    if (held[0]) el.removeAttribute('data-wg-bg');
    if (held[1]) el.removeAttribute('data-wg-pseudo');
    try { found = cssPictures(el, (held[0] || held[1] || !cs) ? getComputedStyle(el) : cs); } catch { found = null; }
    if (held[0]) el.setAttribute('data-wg-bg', '');
    if (held[1]) el.setAttribute('data-wg-pseudo', '');
    if (!found) return;
    const sig = found.own.join(' ') + '|' + found.pseudo.join(' ');
    if (cssSeen.get(el) === sig) return;
    cssSeen.set(el, sig);
    const jobs = [];
    if (found.own.length) { el.setAttribute('data-wg-bg', ''); jobs.push(found.own); } else el.removeAttribute('data-wg-bg');
    if (found.pseudo.length) { el.setAttribute('data-wg-pseudo', ''); jobs.push(found.pseudo); } else el.removeAttribute('data-wg-pseudo');
    if (!jobs.length) return;
    if (textFlagged(words(el))) { gone(el, 'text'); return; }
    const all = [...found.own, ...found.pseudo];
    const judgeAll = async () => {
      let worst = CLEAN;
      for (const src of all) {
        if (plainSvgData(src)) continue;
        if (!/^https?:/i.test(src)) return null; // data: and blob: pictures from CSS cannot be drawn here: not shown
        const s = await ask(el, 'url', src);
        if (!s) return null;
        if (flagged(s)) return s;
        worst = s;
      }
      return worst;
    };
    const settle = (s) => {
      if (cssSeen.get(el) !== sig) return;
      if (flagged(s)) return goneFor(el, 'image', s);
      if (twisted(el)) return;
      el.removeAttribute('data-wg-bg'); el.removeAttribute('data-wg-pseudo');
    };
    (async () => {
      const s = await judgeAll();
      if (s) return settle(s);
      unjudged(sig);
      let n = 0;
      const again = async () => {
        if (!el.isConnected || cssSeen.get(el) !== sig) return;
        const t = await judgeAll();
        if (t) return settle(t);
        unjudged(sig);
        setTimeout(again, n < RETRY.length ? RETRY[n++] : LATE);
      };
      setTimeout(again, RETRY[n++]);
    })();
  }

  // ---- canvas -------------------------------------------------------------------------------------------------------
  // A large canvas shows only once what it holds was drawn here and judged; one that reads as empty (not drawn yet, a
  // WebGL scene, a picture from elsewhere) stays invisible. It is looked at again every 1.5 s while on screen.
  const canvases = new Map();
  function handleCanvas(c) {
    if (!ON.canvas || canvases.has(c)) return; // web.canvas
    hold(c);
    let lastSig = '';
    const check = async () => {
      if (!c.isConnected) { clearInterval(canvases.get(c)); canvases.delete(c); return; }
      if (c.hasAttribute('data-wg-gone')) return;
      const w = c.width, h = c.height, r = c.getBoundingClientRect();
      if ((w < CANVAS || h < CANVAS) && (r.width < CANVAS || r.height < CANVAS)) { show(c); return; }
      const d = drawn(c);
      if (!d) { hold(c); return; }
      const sig = hash(d);
      if (sig === lastSig && okSet.has(c)) return;
      lastSig = sig;
      const s = await ask(c, 'data', d);
      if (s && flagged(s)) goneFor(c, 'canvas', s); else if (s) show(c);
    };
    canvases.set(c, setInterval(() => { if (!document.hidden && distance(c) === 0) check(); }, 1500));
    check();
  }

  // ---- video ----------------------------------------------------------------------------------------------------------
  const vstate = new WeakMap(), vids = new Set();
  async function judgeFrame(v) {
    const d = drawn(v);
    if (d) { try { const s = await B.classifyData(d); return good(s) ? s : null; } catch { return null; } }
    if (!top || !B.classifyRect || !okSet.has(v) || document.hidden) return null; // a snapshot shows only what is on screen
    const r = v.getBoundingClientRect();
    if (r.width < 60 || r.height < 60 || r.bottom < 0 || r.top > innerHeight) return null;
    try { const s = await B.classifyRect({ x: r.left, y: r.top, width: r.width, height: r.height }); return good(s) ? s : null; } catch { return null; }
  }
  function lockVideo(v) {
    // inline, no picture in picture, silent, until a frame is judged
    try { v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', ''); } catch {}
    try { v.disablePictureInPicture = true; v.setAttribute('disablepictureinpicture', ''); } catch {}
    const st = vstate.get(v);
    try { if (!v.muted) { v.muted = true; if (st) st.unmute = true; } } catch {}
  }
  function handleVideo(v, changed) {
    const src = v.currentSrc || v.src || '';
    const st = vstate.get(v);
    if (st && st.src === src && !changed) return;
    vstate.set(v, { src, last: 0, streak: 0, busy: false, judged: false, frames: 0 });
    vids.add(v);
    hold(v);
    if (v.hasAttribute('data-wg-gone')) return;
    if (ON.holdVideo) { try { v.autoplay = false; v.removeAttribute('autoplay'); } catch {} lockVideo(v); } // held until judged (video.holdFirstFrame)
    // Not held for its frames (the laptop): its poster is still a picture, invisible until judged (pictures.hold).
    else if (ON.hold && ON.poster && v.getAttribute('poster')) pin(v);
    if (textFlagged(words(v))) return gone(v, 'text');
    (async () => {
      const poster = ON.poster ? v.getAttribute('poster') : null; // video.poster
      if (poster) {
        let p = ''; try { p = new URL(poster, location.href).href; } catch {}
        const s = p && /^https?:/i.test(p) ? await ask(v, 'url', p) : null;
        if (s && flagged(s)) return goneFor(v, 'video', s);
        if (!s && ON.holdVideo) return; // the poster could not be judged: the video waits for a frame as it plays
      }
      if (!ON.holdVideo) return okVideo(v, false); // not held (video.holdFirstFrame off): shown; frames judged only with video.frames
      await firstFrame(v);
    })();
  }
  async function firstFrame(v) {
    const st = vstate.get(v);
    const until = Date.now() + 4000;
    while (Date.now() < until && v.readyState < 2) await new Promise((r) => setTimeout(r, 150));
    if (v.readyState >= 2) {
      const d = drawn(v);
      if (d) {
        const s = await ask(v, 'data', d);
        if (s && (flagged(s) || frameFlagged(s))) return gone(v, 'video');
        if (s) return okVideo(v, false);
      }
    }
    // no frame yet (it has not been played) or one that cannot be read: with a judged poster it may show; without, it
    // stays invisible and silent, and is judged from its frames once it plays (the frame loop below)
    if (v.getAttribute('poster') && v.readyState < 2) return okVideo(v, true);
    st.waiting = true;
  }
  function okVideo(v, posterOnly) {
    const st = vstate.get(v);
    if (!st || v.hasAttribute('data-wg-gone')) return;
    st.judged = true; st.waiting = false; st.posterOnly = !!posterOnly;
    show(v);
    if (!posterOnly && ON.holdVideo) {
      st.frames++;
      try { v.disablePictureInPicture = false; v.removeAttribute('disablepictureinpicture'); } catch {}
      if (st.unmute) { st.unmute = false; try { v.muted = false; } catch {} }
    }
  }
  // The phone's own full-screen player shows a video whatever the page's style says: not before a frame is judged.
  const fullscreenGuard = (e) => {
    const v = e.target;
    if (!v || v.tagName !== 'VIDEO') return;
    const st = vstate.get(v);
    if (st && st.judged && !st.posterOnly && !v.hasAttribute('data-wg-gone')) return;
    try { v.webkitExitFullscreen && v.webkitExitFullscreen(); } catch {}
    try { v.pause(); } catch {}
    stat('web-video-fullscreen-stopped');
  };
  if (ON.holdVideo) document.addEventListener('webkitbeginfullscreen', fullscreenGuard, true);
  if (ON.holdVideo) document.addEventListener('webkitfullscreenchange', (e) => { if (document.webkitFullscreenElement && document.webkitFullscreenElement.tagName === 'VIDEO') fullscreenGuard({ target: document.webkitFullscreenElement }); }, true);
  if (ON.holdVideo) document.addEventListener('enterpictureinpicture', (e) => fullscreenGuard(e), true);
  setInterval(() => {
    for (const v of vids) {
      if (!v.isConnected) { vids.delete(v); continue; }
      const st = vstate.get(v);
      if (!st || v.hasAttribute('data-wg-gone') || st.busy) continue;
      const src = v.currentSrc || v.src || '';
      if (src !== st.src) { handleVideo(v); continue; }
      if (v.paused || v.ended) continue;
      if (ON.holdVideo && (!st.judged || st.posterOnly)) {
        // playing while no frame is judged yet (only its poster was): invisible and silent until one is judged clean
        if (st.posterOnly) { st.posterOnly = false; st.judged = false; hold(v); }
        lockVideo(v);
        if (Date.now() - st.last < 500) continue;
        st.busy = true; st.last = Date.now();
        const d = drawn(v);
        (d ? B.classifyData(d) : Promise.resolve(null)).then((s) => {
          if (!good(s)) { if (!d) stat('web-video-unreadable'); return; }
          if (flagged(s) || frameFlagged(s)) gone(v, 'video'); else okVideo(v, false);
        }).catch(() => {}).finally(() => { st.busy = false; });
        continue;
      }
      // judged and playing: a frame every few seconds, on screen or not, in the background or picture in picture too
      if (!ON.frames) continue; // video.frames
      const every = 1000 * (v.currentTime > V.longAfterSeconds ? V.longEverySeconds : V.everySeconds);
      if (Date.now() - st.last < every) continue;
      st.busy = true; st.last = Date.now();
      judgeFrame(v).then((s) => {
        if (!s) return;
        if (explicitFrame(s)) return gone(v, 'video');
        if (!frameFlagged(s)) { st.streak = 0; return; }
        if (++st.streak >= V.consecutive) gone(v, 'video'); else stat('web-video-frame-flagged');
      }).finally(() => { st.busy = false; });
    }
  }, 250);

  // ---- words on the page ------------------------------------------------------------------------------------------
  const SKIP_TEXT = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT|SELECT|OPTION|TEMPLATE|CODE|PRE|SVG)$/i;
  let textBlocks = 0;
  function blankText(node) {
    const parent = node.parentElement;
    if (!parent || parent.closest('[data-wg-text],[contenteditable=""],[contenteditable="true"]')) return;
    // Words that are not on the screen (inside display:none: a site's "NSFW content?" confirm box kept hidden in every
    // shop card; 2026-12-15, the false-positive check) go on their own, and never take the card or link around them.
    let shown = true; try { shown = parent.getClientRects().length > 0; } catch {}
    let unit = shown ? parent.closest('p,li,dd,dt,td,th,h1,h2,h3,h4,h5,h6,blockquote,figcaption,caption,label,summary,a,button') : null;
    if (unit && (unit === document.body || (unit.textContent || '').length > 1500)) unit = null;
    if (!unit) {
      // no small block around it: only this run of words goes
      const span = document.createElement('span');
      span.setAttribute('data-wg-text', '');
      parent.insertBefore(span, node); span.appendChild(node);
    } else unit.setAttribute('data-wg-text', '');
    state.text++; stat('web-text');
    textBlocks++;
    if (top && ON.page && textBlocks >= (CFG.pageBlockBlocks || 5)) {
      const total = document.body ? document.body.querySelectorAll('p,li,h1,h2,h3,td,blockquote,figcaption').length : 0;
      if (!total || textBlocks / total >= (CFG.pageBlockShare || 0.2)) blockPage('text');
    }
  }
  function scanText(root) {
    if (!ON.text || !TEXT || work() || !root) return; // web.text
    const probe = root.nodeType === 3 ? root.data : root.textContent;
    if (!probe || !TEXT.test(probe)) return;
    if (root.nodeType === 3) { if (!root.parentElement || !SKIP_TEXT.test(root.parentElement.tagName)) blankText(root); return; }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && SKIP_TEXT.test(n.parentElement.tagName) ? NodeFilter.FILTER_REJECT : TEXT.test(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
    });
    const hits = [];
    for (let n = walker.nextNode(); n && hits.length < 400; n = walker.nextNode()) hits.push(n);
    for (const n of hits) blankText(n);
  }

  // ---- frames this guard may not run in: same-origin about:blank and srcdoc frames get the style (nothing in them
  // shows unless a guard of their own judges it) ---------------------------------------------------------------------
  function guardFrame(f) {
    try {
      const d = f.contentDocument;
      if (!d || !d.documentElement) return;
      if (!d.getElementById('wg-style')) {
        const s = d.createElement('style'); s.id = 'wg-style'; s.textContent = CSS;
        (d.head || d.documentElement).appendChild(s);
      }
    } catch {}
  }

  // ---- everything that comes into the page -----------------------------------------------------------------------
  const PICTURE_SEL = 'img,input[type="image"],object,embed';
  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    const tag = root.tagName;
    if (tag === 'IMG' || (tag === 'INPUT' && root.type === 'image') || tag === 'OBJECT' || tag === 'EMBED') handlePicture(root);
    else if (tag === 'VIDEO') handleVideo(root);
    else if (tag === 'CANVAS') handleCanvas(root);
    else if (tag === 'IFRAME' || tag === 'FRAME') { guardFrame(root); root.addEventListener('load', () => guardFrame(root)); }
    else if (tag === 'image' || tag === 'IMAGE') handlePicture(root);
    const all = root.firstElementChild ? [root, ...root.querySelectorAll('*')] : [root];
    if (root.firstElementChild) {
      for (const el of root.querySelectorAll(PICTURE_SEL)) if (el.tagName !== 'INPUT' || el.type === 'image') handlePicture(el);
      for (const el of root.querySelectorAll('video')) handleVideo(el);
      for (const el of root.querySelectorAll('canvas')) handleCanvas(el);
      for (const el of root.querySelectorAll('svg image')) handlePicture(el);
      for (const el of root.querySelectorAll('iframe,frame')) { guardFrame(el); el.addEventListener('load', () => guardFrame(el)); }
    }
    css(all);
  }
  function css(list) {
    // CSS pictures and shadow roots, read once style is known
    let n = 0;
    for (const el of list) {
      if (el.nodeType !== 1) continue;
      const sr = shadowOf(el); if (sr) watchShadow(sr);
      if (++n > 8000 || el.tagName === 'IMG' || el.tagName === 'VIDEO' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      let cs; try { cs = getComputedStyle(el); } catch { continue; }
      handleCss(el, cs);
    }
  }
  // A host's shadow root, open or closed: a closed one is left closed for the page (bot checks look for that) and
  // opened only from this world, where Chrome allows it (chrome.dom); elsewhere a closed root is out of sight.
  function shadowOf(el) {
    if (el.shadowRoot) return el.shadowRoot;
    try { const d = typeof chrome !== 'undefined' && chrome.dom; return d && d.openOrClosedShadowRoot ? d.openOrClosedShadowRoot(el) || null : null; } catch { return null; }
  }
  function watchShadow(root) {
    if (roots.has(root)) return;
    roots.add(root);
    styleIn(root);
    observe(root);
    for (const el of root.children) scan(el);
  }
  function onMutations(list) {
    if (!document.getElementById('wg-style')) addStyle();
    for (const m of list) {
      if (m.type === 'attributes') {
        const t = m.target;
        const a = m.attributeName;
        if (a === 'data-wg-ok') { if (t.hasAttribute('data-wg-ok') && !okSet.has(t)) t.removeAttribute('data-wg-ok'); continue; }
        if (a === 'data-wg-gone' || a === 'data-wg-bg' || a === 'data-wg-pseudo') continue; // ours (a page taking one off is put right below)
        if (a === 'style' || a === 'class') {
          if (t.nodeType !== 1) continue;
          if (pinned(t)) pin(t); // the page's own style does not show what waits or is gone
          if (t.tagName === 'IMG' || t.tagName === 'VIDEO') { if (okSet.has(t) && twisted(t)) hold(t); continue; }
          try { handleCss(t, getComputedStyle(t)); } catch {}
          continue;
        }
        if (a === 'content') { if (t.tagName === 'META') checkPage(); continue; }
        if (t.tagName === 'IMG' || t.tagName === 'INPUT' || t.tagName === 'OBJECT' || t.tagName === 'EMBED' || t.tagName === 'image' || t.tagName === 'IMAGE') handlePicture(t, true);
        else if (t.tagName === 'VIDEO') handleVideo(t, true);
        else if (t.tagName === 'SOURCE' && t.parentElement) { const p = t.parentElement; if (p.tagName === 'VIDEO') handleVideo(p, true); else { const i = p.querySelector('img'); if (i) handlePicture(i, true); } }
        continue;
      }
      if (m.type === 'characterData') { scanText(m.target); continue; }
      for (const n of m.addedNodes) {
        if (n.nodeType === 1) {
          if (n.tagName === 'TITLE' || n.tagName === 'META' || (n.parentElement && n.parentElement.tagName === 'TITLE')) checkPage();
          if (n.tagName === 'SOURCE' && n.parentElement) { const p = n.parentElement; if (p.tagName === 'VIDEO') handleVideo(p, true); else { const i = p.querySelector('img'); if (i) handlePicture(i, true); } }
          scan(n);
          if (n.isConnected) scanText(n);
        } else if (n.nodeType === 3) {
          if (n.parentElement && n.parentElement.tagName === 'TITLE') checkPage(); else scanText(n);
        }
      }
    }
  }
  const FILTER = ['src', 'srcset', 'poster', 'href', 'xlink:href', 'data', 'style', 'class', 'content', 'data-wg-ok'];
  function observe(root) {
    new MutationObserver(onMutations).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: FILTER });
  }
  function start() {
    addStyle();
    checkPage();
    if (state.page) return;
    scan(document.documentElement);
    scanText(document.body);
  }
  // Before anything else is in the page: the style (the document element exists at document start)
  if (!addStyle()) new MutationObserver((_, o) => { if (addStyle()) o.disconnect(); }).observe(document, { childList: true });
  // A site on the blocked list goes at once, before any of it is drawn (blockSites).
  if (ON.blockSites && host && S.blocked(host)) blockPage('site');
  roots.add(document);
  try { B.warm && B.warm(); } catch {}
  observe(document);
  // A shadow root made after its host is in the page: the page-world helper (web-guard-page.js) says so at once.
  document.addEventListener('__wg_shadow', (e) => { const h = e.composedPath ? e.composedPath()[0] : e.target; const sr = h && shadowOf(h); if (sr) watchShadow(sr); }, true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
  addEventListener('load', () => { checkPage(); if (!state.page) css(document.querySelectorAll('body *')); }, { once: true });
  // a <picture> or srcset that picks another file (the screen turned, a source came in): judged again once loaded
  document.addEventListener('load', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && seen.has(t) && seen.get(t) !== pictureSrc(t)) handlePicture(t, true); }, true);
  // The style kept whole in every root, and a sweep for shadow roots the helper could not announce.
  setInterval(() => { for (const r of roots) { if (r !== document && !r.host.isConnected) { roots.delete(r); continue; } styleIn(r); } }, 1000);
});
