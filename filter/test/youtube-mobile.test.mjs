// The iPhone's YouTube app: YouTube's mobile page (m.youtube.com) with the scripts the app runs on it, in the order it
// runs them (ios/Browser/Filter/InstagramFilter.swift scriptNames, YouTubeApp.configScript): the laptop's YouTube
// filter with the laptop's config, its hide rules (Shorts), yt-tidy.js, and yt-background.js in the page's world.
//   node filter/test/youtube-mobile.test.mjs            (ENGINE=webkit for WebKit)
//   LIVE=1 node filter/test/youtube-mobile.test.mjs     also on the live m.youtube.com, signed out, as an iPhone
// The fixture is shaped like m.youtube.com as it was read live on 2026-12-17 (ytm-video-with-context-renderer tiles,
// a grid-shelf-view-model of ytm-shorts-lockup-view-model, the ytm-pivot-bar bottom bar). LIVE=1 proves the
// selectors still find YouTube's own tiles; it searches only ordinary words and one in-scope phrase.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const pw = require('playwright');
const engine = pw[process.env.ENGINE || 'chromium'];
let failed = 0;
const check = (name, ok, x = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${ok ? '' : x}`); if (!ok) failed++; };

// WebKit's Swift forms of these calls link a library iOS 18 does not have, and the app then does not open at all
// (README); the unit tests do not see it, for Xcode lends them that library. The `__` forms are the ones to use.
{
  const ios = path.join(here, '..', '..', 'ios'), wrong = [];
  for (const f of fs.readdirSync(ios, { recursive: true }).map(String).filter((n) => n.endsWith('.swift') && !/Tests[\\/]/.test(n))) {
    if (/\.(evaluateJavaScript|callAsyncJavaScript)\([^\n]*, in: /.test(fs.readFileSync(path.join(ios, f), 'utf8'))) wrong.push(f);
  }
  check('the apps open on iOS 18: no call links the WebKit Swift library', wrong.length === 0, wrong.join(', '));
}

const cfg = JSON.parse(fs.readFileSync(path.join(here, '..', 'config', 'filter-config.json'), 'utf8'));
const read = (n) => fs.readFileSync(path.join(shared, n), 'utf8');
// The app's order (InstagramFilter.scriptNames for the YouTube app); "=" entries are YouTubeApp's inline scripts.
const order = ['filter-config.js', 'rules.js', '=bridge', '=yt-config', 'hide-rules.js', '=yt-hide-rules', 'hide-engine.js', 'youtube-filter.js', 'yt-tidy.js', 'typed.js', 'attempt-lock.js'];
const inline = {
  // A bridge like the phone's: a thumbnail whose address says "sexy" scores as the suggestive judge would flag it.
  '=bridge': `globalThis.IGFilterBridge = { classifyUrl: (u) => Promise.resolve(/sexy/.test(u) ? { Sexy: 0.9, Porn: 0.02, Hentai: 0, Neutral: 0.05, Drawing: 0.03, Revealing: 0.5, Attire: 0.1 } : /attire/.test(u) ? { Sexy: 0.1, Porn: 0, Hentai: 0, Neutral: 0.8, Drawing: 0.1, Revealing: 0.4, Attire: 0.9 } : { Sexy: 0.02, Porn: 0, Hentai: 0, Neutral: 0.95, Drawing: 0.03, Revealing: 0.05, Attire: 0.02 }), stat: (n) => { (globalThis.__stats = globalThis.__stats || []).push(n); } };`,
  '=yt-config': `globalThis.__youtubeConfig = ${JSON.stringify(cfg.youtube)}; globalThis.__ytHideRules = ${JSON.stringify(cfg.hideRules)}; globalThis.__ytTuning = ${JSON.stringify(cfg.tuning || null)};`,
  '=yt-hide-rules': 'if (globalThis.FilterHideRules && globalThis.__ytHideRules) globalThis.__filterHideRules = globalThis.FilterHideRules.fromConfig(globalThis.__ytHideRules, globalThis.__ytTuning);',
};
const filterScripts = order.map((n) => inline[n] || read(n)).join('\n;\n');
const pageScript = read('yt-background.js');

const thumb = (kind, id) => `https://i.ytimg.com/vi/${kind}-${id}/hq720.jpg`;
const tile = (id, title, channel, kind = 'plain') => `
<ytm-video-with-context-renderer id="${id}" class="item adaptive-feed-item"><ytm-media-item>
 <a href="/watch?v=${id}" class="media-item-thumbnail-container" aria-hidden="true"><ytm-thumbnail-cover class="video-thumbnail-container-large"><img class="ytCoreImageHost video-thumbnail-img" alt="" src="${thumb(kind, id)}" style="display:block;width:360px;height:202px"></ytm-thumbnail-cover></a>
 <div class="media-item-details"><div class="media-channel"><ytw-channel-thumbnail-with-link-renderer><a href="/@${channel.replace(/\s/g, '').toLowerCase()}" aria-label="Go to channel ${channel}"><img class="ytProfileIconImage" alt="Go to channel ${channel}"></a></ytw-channel-thumbnail-with-link-renderer></div>
 <div class="media-item-info"><div class="media-item-metadata"><a href="/watch?v=${id}"><h3 class="media-item-headline"><span class="ytAttributedStringHost" role="text">${title}</span></h3>
 <div><ytm-badge-and-byline-renderer class="ytmBadgeAndBylineRendererHost"><span class="ytmBadgeAndBylineRendererItemByline"><span class="ytAttributedStringHost">${channel}</span></span><span>•</span><span class="ytmBadgeAndBylineRendererItemByline"><span>461K views</span></span></ytm-badge-and-byline-renderer></div></a></div></div></div>
</ytm-media-item></ytm-video-with-context-renderer>`;

const searchPage = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>fuzz pedal demo - YouTube</title></head><body style="margin:0;font:14px Roboto,Arial">
<ytm-app><ytm-mobile-topbar-renderer style="display:block;height:48px"></ytm-mobile-topbar-renderer>
<ytm-search><ytm-section-list-renderer><lazy-list><ytm-item-section-renderer>
${tile('fuzz', 'Death By Audio - Fuzz War Demo', 'Death By Audio')}
${tile('latex', 'Latex catsuit try on', 'Shiny Looks')}
${tile('hypno', 'Sleep hypnosis for deep rest', 'Calm Voice')}
${tile('asmr', 'ASMR tapping and scratching for sleep', 'Quiet Sounds')}
${tile('vlog', 'Summer vlog day 4', 'Daily Vlogs', 'sexy')}
${tile('dj', 'Techno DJ mix 2026', 'Club Nights', 'attire')}
${tile('swim', 'Learn to swim freestyle: technique drills', 'Swim Coach')}
<grid-shelf-view-model id="shorts" style="display:block"><div class="shelf-header-layout-wiz"><h2>Shorts</h2></div>
 <ytm-shorts-lockup-view-model class="shortsLockupViewModelHost"><a href="/shorts/2H1Xx-nfFpE" class="shortsLockupViewModelHostEndpoint reel-item-endpoint"><img src="${thumb('plain', 's1')}" style="width:150px;height:260px"><h3><span>Behringer Super Fuzz #guitarpedals</span></h3></a></ytm-shorts-lockup-view-model>
</grid-shelf-view-model>
</ytm-item-section-renderer></lazy-list></ytm-section-list-renderer></ytm-search>
<div id="sheet" role="dialog">
 <ytm-menu-service-item-renderer id="incog"><button>Turn on Incognito</button></ytm-menu-service-item-renderer>
 <ytm-menu-navigation-item-renderer id="history"><a href="/feed/history">History</a></ytm-menu-navigation-item-renderer>
 <ytm-menu-service-item-renderer id="settings"><button>Settings</button></ytm-menu-service-item-renderer>
</div>
<div id="hist"><ytm-button-renderer id="clearall"><button aria-label="Clear all watch history"><span>Clear all watch history</span></button></ytm-button-renderer>
 <ytm-button-renderer id="pause"><button><span>Pause watch history</span></button></ytm-button-renderer>
 <ytm-menu-service-item-renderer id="remove"><button>Remove from watch history</button></ytm-menu-service-item-renderer>
 <ytm-menu-service-item-renderer id="later"><button>Save to Watch later</button></ytm-menu-service-item-renderer></div>
<ytm-settings-switch-renderer id="pauseswitch"><div>Pause watch history</div><div>Videos you watch while watch history is paused won't show up in history</div><button role="switch">off</button></ytm-settings-switch-renderer>
<ytm-settings-switch-renderer id="restricted"><div>Restricted Mode</div><div>This helps hide potentially mature videos</div><button role="switch">off</button></ytm-settings-switch-renderer>
<div role="dialog" id="rmdialog"><h2>Remove from search history?</h2><p>fuzz pedal demo</p><button id="rmcancel">Cancel</button><button id="rmok">Remove</button></div>
<div role="dialog" id="otherdialog"><h2>Report video?</h2><button id="otherok">Remove</button></div>
<div role="listbox" id="sugg"><div role="option">fuzz pedal demo<button id="suggrm" aria-label="Remove fuzz pedal demo">x</button></div><div role="option" id="suggopt">fuzz face</div></div>
<ytm-pivot-bar-renderer role="tablist" style="display:flex">
 <ytm-pivot-bar-item-renderer id="tabhome"><div role="tab" class="pivot-bar-item-tab pivot-w2w"><span>Home</span></div></ytm-pivot-bar-item-renderer>
 <ytm-pivot-bar-item-renderer id="tabshorts"><div role="tab" class="pivot-bar-item-tab pivot-shorts"><span>Shorts</span></div></ytm-pivot-bar-item-renderer>
 <ytm-pivot-bar-item-renderer id="tabsubs"><div role="tab" class="pivot-bar-item-tab pivot-subs"><span>Subscriptions</span></div></ytm-pivot-bar-item-renderer>
 <ytm-pivot-bar-item-renderer id="tabyou"><div role="tab" class="pivot-bar-item-tab pivot-you"><span>You</span></div></ytm-pivot-bar-item-renderer>
</ytm-pivot-bar-renderer></ytm-app></body></html>`;

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEUgAAAABJRU5ErkJggg==', 'base64');
const clip = fs.readFileSync(path.join(here, 'fixtures', 'media', 'player.mp4'));
const watchPage = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>A video - YouTube</title></head><body style="margin:0">
<ytm-app><ytm-watch><div id="player-container-id" class="player-container"><div id="movie_player" class="html5-video-player"><video class="video-stream html5-main-video" src="/clip.mp4" muted playsinline loop style="width:100%;height:220px"></video></div></div>
<ytm-slim-video-metadata-section-renderer><yt-video-metadata-view-model><h2 class="ytVideoMetadataViewModelTitle"><span>Latex catsuit try on</span></h2>
<yt-video-subtitle-view-model><span class="ytVideoSubtitleViewModelBoldSubstring">@shinylooks</span> <span>7.8K likes</span></yt-video-subtitle-view-model></yt-video-metadata-view-model></ytm-slim-video-metadata-section-renderer>
<ytm-single-column-watch-next-results-renderer><ytm-item-section-renderer>
${tile('next1', 'Morning routine', 'Shiny Looks')}
${tile('next2', 'Fuzz pedal shootout', 'Pedal Shop')}
</ytm-item-section-renderer></ytm-single-column-watch-next-results-renderer></ytm-watch></ytm-app>
<script>
  window.__heard = 0;
  document.addEventListener('visibilitychange', () => { window.__heard++; if (document.hidden) document.querySelector('video').pause(); });
</script></body></html>`;

async function newPage(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: process.env.ENGINE !== 'firefox' && (process.env.ENGINE || 'chromium') === 'chromium' ? true : undefined });
  const page = await context.newPage();
  await page.addInitScript({ content: pageScript });
  await page.addInitScript({ content: `(() => { ${filterScripts} })();` });
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'i.ytimg.com') return route.fulfill({ status: 200, contentType: 'image/png', body: png });
    if (u.pathname === '/clip.mp4') return route.fulfill({ status: 200, contentType: 'video/mp4', body: clip });
    if (u.pathname === '/results') return route.fulfill({ status: 200, contentType: 'text/html', body: searchPage });
    if (u.pathname === '/watch') return route.fulfill({ status: 200, contentType: 'text/html', body: watchPage });
    if (u.pathname === '/') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>YouTube</title><p id="home">home</p>' });
    return route.fulfill({ status: 404, body: '' });
  });
  return page;
}
const gone = (page, ids) => page.evaluate((ids) => Object.fromEntries(ids.map((id) => { const e = document.getElementById(id); if (!e) return [id, 'missing']; const s = getComputedStyle(e); return [id, s.display === 'none' || s.visibility === 'hidden' ? 'gone' : 'shown']; })), ids);

const browser = await engine.launch();
try {
  // ---- the search page ----
  const page = await newPage(browser);
  await page.goto('https://m.youtube.com/results?search_query=fuzz+pedal+demo');
  const want = { fuzz: 'shown', latex: 'gone', hypno: 'gone', asmr: 'shown', vlog: 'gone', dj: 'gone', swim: 'shown', shorts: 'gone',
    incog: 'gone', history: 'shown', settings: 'shown', clearall: 'gone', pause: 'gone', remove: 'gone', later: 'shown',
    tabhome: 'shown', tabshorts: 'gone', tabsubs: 'shown', tabyou: 'shown',
    pauseswitch: 'gone', restricted: 'shown', rmcancel: 'shown', rmok: 'gone', otherok: 'shown', suggrm: 'gone', suggopt: 'shown' };
  let got = {};
  for (let i = 0; i < 40; i++) { got = await gone(page, Object.keys(want)); if (JSON.stringify(got) === JSON.stringify(want)) break; await page.waitForTimeout(150); }
  for (const [id, w] of Object.entries(want)) check(`search page: ${id} ${w}`, got[id] === w, `got ${got[id]}`);
  const box = await page.evaluate(() => { const r = document.getElementById('latex').getBoundingClientRect(); return [r.width, r.height]; });
  check('a tile that goes keeps its box (YouTube\'s list as YouTube laid it out)', box[0] > 300 && box[1] > 150, JSON.stringify(box));
  const why = await page.evaluate(() => ({ latex: document.getElementById('latex').getAttribute('data-ytf-gone'), vlog: document.getElementById('vlog').getAttribute('data-ytf-gone'), dj: document.getElementById('dj').getAttribute('data-ytf-gone') }));
  check('the reasons: title words, the suggestive thumbnail, the revealing-thumbnail line (attire 0.85)', /^text:/.test(why.latex) && why.vlog === 'thumbnail' && why.dj === 'thumbnail-attire', JSON.stringify(why));

  // ---- the watch page: the video being watched is never touched; its channel's tiles leave the list ----
  const w = await newPage(browser);
  await w.goto('https://m.youtube.com/watch?v=abc');
  await w.evaluate(() => document.querySelector('video').play().catch(() => {}));
  let wg = {};
  for (let i = 0; i < 40; i++) { wg = await gone(w, ['next1', 'next2', 'movie_player', 'player-container-id']); if (wg.next1 === 'gone') break; await w.waitForTimeout(200); }
  check('watch page: a tile of the channel being watched (by its @handle) goes', wg.next1 === 'gone', JSON.stringify(wg));
  check('watch page: another channel\'s tile stays', wg.next2 === 'shown', JSON.stringify(wg));
  check('watch page: the player is never touched', wg.movie_player === 'shown' && wg['player-container-id'] === 'shown', JSON.stringify(wg));
  const v = await w.evaluate(() => { const v = document.querySelector('video'); return { muted: v.muted, hidden: getComputedStyle(v).visibility, marked: v.closest('[data-ytf-gone]') !== null }; });
  check('watch page: the video is not hidden or marked', v.hidden === 'visible' && !v.marked, JSON.stringify(v));

  // ---- the page never hears it is hidden (yt-background.js, in the page's own world) ----
  const vis = await w.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('visibilitychange')); return { hidden: document.hidden, state: document.visibilityState, heard: window.__heard, api: typeof window.__ytBg.resume, frozen: Object.isFrozen(window.__ytBg) }; });
  check('the page reads visible and never hears visibilitychange', vis.hidden === false && vis.state === 'visible' && vis.heard === 0, JSON.stringify(vis));
  check('the resume hook is there and cannot be changed by the page', vis.api === 'function' && vis.frozen, JSON.stringify(vis));
  const hook = await w.evaluate(async () => {
    // A stand-in video (the hook needs only paused/ended/readyState/play() and its pause event): headless WebKit on
    // Windows plays no H.264.
    const v = document.createElement('video'); document.body.appendChild(v);
    let paused = false, plays = 0;
    Object.defineProperty(v, 'paused', { get: () => paused }); Object.defineProperty(v, 'readyState', { get: () => 4 });
    v.play = () => { plays++; paused = false; return Promise.resolve(); };
    const pause = () => { paused = true; v.dispatchEvent(new Event('pause')); };
    document.querySelector('#movie_player video').pause(); document.querySelector('#movie_player video').remove();
    const out = [];
    out.push(window.__ytBg.leaving());              // kept
    pause(); out.push(paused ? 'paused' : 'played'); // WebKit's pause as the app goes: played again at once
    out.push(window.__ytBg.resume());               // playing (the window narrows to a few seconds)
    paused = true; out.push(window.__ytBg.resume()); // asked (paused without an event: played again)
    window.__ytBg.back();
    pause(); out.push(paused ? 'paused' : 'played'); // a pause once the app is back stays a pause
    out.push(window.__ytBg.resume());               // none
    paused = true; out.push(window.__ytBg.leaving()); // none: nothing playing, nothing noted
    return out.join(' ') + ' plays:' + plays;
  });
  check('leaving notes the playing video; its pauses are answered while the app goes; after that a pause stays', hook === 'kept played playing asked paused none none plays:2', hook);

  // ---- the search box's recent searches, "No results" and the back arrow (ios/YouTube/yt-list.js, the YouTube app only) ----
  {
    const l = await newPage(browser);
    const now = Date.now();
    await l.addInitScript({ content: `window.__asked = []; window.__recent = ${JSON.stringify([['pinned one', 3], ['guitar pedals', 1], ['pool cue tips', 2], ['Guitar pedal board', 5], ['too old', 60 * 25]].map(([q, m]) => ({ q, at: now - m * 60e3 })))};
      window.webkit = { messageHandlers: { ytl: { postMessage: (a) => { window.__asked.push(a); return Promise.resolve(a === 'recent' ? window.__recent : true); } } } };\n` + fs.readFileSync(path.join(here, '..', '..', 'ios', 'YouTube', 'yt-list.js'), 'utf8') });
    await l.addInitScript({ content: `(() => { ${filterScripts} })();` });
    await l.goto('https://m.youtube.com/');
    // YouTube's bar while searching, as read live on 2026-12-31.
    await l.evaluate(() => { document.body.innerHTML = '<ytm-app style="background:#0f0f0f;color:#f1f1f1"><ytm-mobile-topbar-renderer style="position:fixed;top:0;left:0;right:0;z-index:4"><header class="mobile-topbar-header" style="position:relative;display:flex;height:48px;color:#f1f1f1;background:#212121"><ytm-home-logo style="display:block;width:117px">YouTube</ytm-home-logo><yt-searchbox><form action="/results"><input name="search_query" class="yt-searchbox-input"></form><div role="listbox" style="background:rgb(33,33,33);color:rgb(255,255,255)"><div class="ytSuggestionComponentSuggestion">theirs</div></div></yt-searchbox><div class="mobile-topbar-header-content" style="color:#f1f1f1">dots</div></header></ytm-mobile-topbar-renderer><div id="page" style="padding-top:60px">the page</div></ytm-app>';
      document.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); window.__sent = e.target.search_query.value; history.pushState({}, '', '/results?search_query=' + encodeURIComponent(window.__sent)); }); });
    const list = () => l.evaluate(() => [...document.querySelectorAll('#ytl-recent .q')].map((q) => q.textContent).join('|') || 'none');
    await l.waitForTimeout(100);
    check('recent searches: nothing while the search is not open', await list() === 'none', await list());
    await l.evaluate(() => document.querySelector('.mobile-topbar-header').setAttribute('data-mode', 'searching'));
    await l.waitForTimeout(50);
    check('recent searches: there with the box, in the app\'s order, none past 24 hours', await list() === 'pinned one|guitar pedals|pool cue tips|Guitar pedal board', await list());
    check('recent searches: nothing of YouTube\'s', await l.evaluate(() => document.querySelector('[role=listbox]').getClientRects().length === 0));
    const m = await l.evaluate(() => { const r = document.querySelector('#ytl-recent > div'), b = r.querySelector('.to'), B = b.getBoundingClientRect(), i = b.querySelector('svg').getBoundingClientRect(), R = r.getBoundingClientRect(), mid = (x) => x.top + x.height / 2, L = getComputedStyle(document.getElementById('ytl-recent')); return { top: R.top, row: R.height, w: B.width, h: B.height, icon: i.width, right: R.right - i.right, dim: getComputedStyle(b.querySelector('svg')).opacity, off: Math.abs(mid(i) - mid(R)), bg: getComputedStyle(b).backgroundColor, list: L.backgroundColor, size: L.fontSize }; });
    check('recent searches: one surface, the arrow small and dim, level, 48 x 48', m.top === 48 && m.row === 48 && m.w === 48 && m.h === 48 && m.icon === 18 && m.right === 12 && m.dim === '0.6' && m.off <= 1 && m.bg === 'rgba(0, 0, 0, 0)' && m.list === 'rgb(33, 33, 33)' && m.size === '16px', JSON.stringify(m));
    check('recent searches: no control that clears, hides or removes', await l.evaluate(() => [...document.querySelectorAll('#ytl-recent button')].every((b) => b.className === 'q' || b.className === 'to')));
    await l.locator('.yt-searchbox-input').fill('GUITAR  p');
    check('recent searches: only what holds the words typed', await list() === 'guitar pedals|Guitar pedal board', await list());
    await l.locator('#ytl-recent .to').nth(1).click({ position: { x: 3, y: 3 } });
    check('recent searches: the arrow puts it in the box', await l.evaluate(() => document.querySelector('.yt-searchbox-input').value + ' ' + !window.__sent) === 'Guitar pedal board true');
    await l.locator('.yt-searchbox-input').fill('zzz');
    check('recent searches: nothing at all when none match', await l.evaluate(() => !document.getElementById('ytl-recent')));
    await l.locator('.yt-searchbox-input').fill('');
    await l.locator('#ytl-recent .q').nth(2).click();
    check('recent searches: a tap searches through YouTube\'s own form', await l.evaluate(() => window.__sent + ' ' + location.pathname) === 'pool cue tips /results', await l.evaluate(() => window.__sent + ' ' + location.href));
    // The back arrow: none on the home page; elsewhere before the logo, YouTube's own elements in their order.
    await l.evaluate(() => { document.querySelector('.mobile-topbar-header').removeAttribute('data-mode'); document.activeElement.blur(); document.querySelector('yt-searchbox').remove(); history.pushState({}, '', '/'); });
    const arrow = () => l.evaluate(() => { const b = document.getElementById('ytl-back'); if (!b) return 'none'; const r = b.getBoundingClientRect(), g = document.querySelector('ytm-home-logo').getBoundingClientRect(); return [r.width, r.height, r.left === g.left - 36, getComputedStyle(b).color, b.parentElement.firstElementChild.tagName].join(' '); });
    await l.waitForTimeout(1100);
    check('back arrow: none on the home page', await arrow() === 'none', await arrow());
    await l.evaluate(() => { history.pushState({}, '', '/watch?v=abc'); document.body.append(' '); });
    await l.waitForTimeout(100);
    check('back arrow: on the watch page, 44 x 48, before the logo, in the bar\'s colour', await arrow() === '44 48 true rgb(241, 241, 241) YTM-HOME-LOGO', await arrow());
    await l.evaluate(() => document.getElementById('ytl-back').click());
    check('back arrow: it asks the app to go back', await l.evaluate(() => window.__asked.includes('back')));
    // A stopped search: the bar stays, the page under it is out of view, and only the app takes that away.
    const none = () => l.evaluate(() => [document.getElementById('page').getClientRects().length, document.querySelector('header').getClientRects().length, (document.getElementById('ytl-none') || {}).textContent || '-', !!document.getElementById('ytl-back')].join(' '));
    check('stopped search: "No results" under YouTube\'s bar, with the back arrow', await l.evaluate(() => window.__ytList.none(true)) === true && await none() === '0 1 No results true', await none());
    await l.evaluate(() => { document.getElementById('ytl-none').remove(); const d = document.createElement('div'); d.id = 'late'; d.textContent = 'late results'; document.querySelector('ytm-app').append(d); });
    await l.waitForTimeout(100);
    check('stopped search: what the page adds later is out of view too', await none() === '0 1 No results true' && await l.evaluate(() => document.getElementById('late').getClientRects().length === 0), await none());
    await l.evaluate(() => window.__ytList.none(false));
    check('stopped search: the app takes it away', await none() === '1 1 - true', await none());
    await l.evaluate(() => { const b = document.createElement('button'); b.className = 'mobile-topbar-back-arrow'; document.querySelector('.mobile-topbar-header').prepend(b); });
    await l.waitForTimeout(100);
    check('back arrow: gone while YouTube shows its own (searching)', await arrow() === 'none', await arrow());
    await l.evaluate(() => document.querySelector('header').remove());
    check('stopped search: without YouTube\'s bar the app keeps its own screen', await l.evaluate(() => window.__ytList.none(true)) === false);
  }

  // ---- leaving the app (ios/YouTube/yt-leave.js, the YouTube app only): the page's side, on a stand-in for the
  // iPhone's presentation modes ----
  {
    const l = await newPage(browser);
    await l.addInitScript({ content: `window.__said = []; window.webkit = { messageHandlers: { ytp: { postMessage: (m) => window.__said.push(m) } } };
      { const P = HTMLVideoElement.prototype; const st = new WeakMap(); const g = (v) => { if (!st.has(v)) st.set(v, { paused: true, mode: 'inline', muted: false }); return st.get(v); };
        const def = (n, get, set) => Object.defineProperty(P, n, { configurable: true, get, set: set || (() => {}) });
        def('paused', function () { return g(this).paused; }); def('ended', () => false); def('muted', function () { return g(this).muted; }, function (x) { g(this).muted = x; }); def('volume', () => 1);
        def('webkitPresentationMode', function () { return g(this).mode; });
        P.play = function () { g(this).paused = false; this.dispatchEvent(new Event('play')); this.dispatchEvent(new Event('playing')); return Promise.resolve(); };
        HTMLMediaElement.prototype.pause = function () { if (g(this).paused) return; g(this).paused = true; this.dispatchEvent(new Event('pause')); };
        P.webkitSupportsPresentationMode = () => true;
        P.webkitSetPresentationMode = function (m) { const was = g(this).mode; g(this).mode = m; this.dispatchEvent(new Event('webkitpresentationmodechanged', { bubbles: true })); if (m === 'picture-in-picture') this.dispatchEvent(new Event('enterpictureinpicture', { bubbles: true })); if (was === 'fullscreen' && m === 'inline') { this.dispatchEvent(new Event('webkitendfullscreen', { bubbles: true })); window.__pause(this); } }; const raw = HTMLMediaElement.prototype.pause; window.__pause = (v) => raw.call(v); }\n` + fs.readFileSync(path.join(here, '..', '..', 'ios', 'YouTube', 'yt-leave.js'), 'utf8') });
    await l.goto('https://m.youtube.com/watch?v=abc');
    const r = await l.evaluate(async () => {
      const v = document.createElement('video'); v.className = 'html5-main-video'; v.style.cssText = 'display:block;width:320px;height:180px'; document.body.append(v);
      let heard = 0; for (const t of ['webkitpresentationmodechanged', 'enterpictureinpicture', 'webkitendfullscreen']) v.addEventListener(t, () => { heard++; });
      const byWebKit = () => window.__pause(v); // (the page's own pause is one of the filter world's here)
      const L = window.__ytLeave, out = {}, mode = () => v.webkitPresentationMode, wait = (ms) => new Promise((f) => setTimeout(f, ms));
      out.paused = L.enter() + ' ' + mode();
      await v.play();
      out.told = JSON.stringify(window.__said.filter((m) => m.t === 'state').pop());
      out.enter = L.enter() + ' ' + mode();
      v.webkitSetPresentationMode('picture-in-picture'); out.opened = mode() + ' ' + L.inWindow();
      out.back = L.back() + ' ' + mode() + ' ' + (v.paused ? 'paused' : 'playing') + ' heard ' + heard;
      await wait(1700);
      // His own full screen, left and come back to without a window: it stays, and YouTube hears of it.
      v.webkitSetPresentationMode('fullscreen'); out.own = L.leaving() + ' ' + L.back() + ' ' + mode() + ' heard ' + heard;
      // Left in his own full screen, and iOS opened the window: back in the page.
      L.leaving(); v.webkitSetPresentationMode('picture-in-picture'); out.window = L.back() + ' ' + mode() + ' heard ' + heard;
      await wait(1700);
      // Not left after all, and the move has paused it: it plays on, in the page, also when the pause comes late.
      L.enter(); byWebKit(); out.cut = window.__said.filter((m) => m.t === 'pause').pop().cut; out.stayed = L.back(true) + ' ' + mode() + ' ' + (v.paused ? 'paused' : 'playing');
      await wait(600); byWebKit(); out.late = v.paused ? 'paused' : 'playing';
      await wait(1700); byWebKit(); out.slow = v.paused ? 'paused' : 'playing'; // a slow device's
      byWebKit(); out.his = (v.paused ? 'paused' : 'playing') + ' ' + window.__said.filter((m) => m.t === 'pause').pop().cut; // and after that a pause is his
      out.hisBack = L.back(true) + ' ' + (v.paused ? 'paused' : 'playing'); await v.play();
      byWebKit(); out.asked = L.resume(false) + ' ' + !v.paused;
      // Full screen closed by hand: by the swipe the pause comes after, at the X just before.
      const state = () => (v.paused ? 'paused' : 'playing'), last = () => JSON.stringify(window.__said.filter((m) => m.t === 'closed').pop());
      await v.play(); v.webkitSetPresentationMode('fullscreen'); v.webkitSetPresentationMode('inline'); out.swipe = state();
      await wait(300); byWebKit(); out.swipe += ' ' + state(); await wait(1700); out.swipeSaid = last(); byWebKit(); out.after = state(); await v.play();
      v.webkitSetPresentationMode('fullscreen'); byWebKit(); v.webkitSetPresentationMode('inline'); out.x = state(); await wait(1800); out.xSaid = last();
      // Paused by hand before, paused by the filter, and stopped by the sleep timer: it stays.
      v.webkitSetPresentationMode('fullscreen'); byWebKit(); await wait(400); v.webkitSetPresentationMode('inline'); await wait(300); out.hand = state() + ' ' + last(); await v.play();
      v.webkitSetPresentationMode('fullscreen'); v.pause(); v.webkitSetPresentationMode('inline'); out.filter = state(); await wait(1800); await v.play();
      v.webkitSetPresentationMode('fullscreen'); v.webkitSetPresentationMode('inline'); await wait(200); v.pause(); out.filter += ' ' + state(); await wait(1800); await v.play();
      window.__ytSleep = { asleep: true }; v.webkitSetPresentationMode('fullscreen'); v.webkitSetPresentationMode('inline'); out.asleep = state(); delete window.__ytSleep; await v.play();
      document.documentElement.setAttribute('data-attempt-lock', 'audio'); v.webkitSetPresentationMode('fullscreen'); v.webkitSetPresentationMode('inline'); out.hour = state(); await v.play();
      document.documentElement.setAttribute('data-attempt-lock', 'audio'); out.sound = L.enter() + ' ' + mode();
      out.titles = JSON.stringify(window.__said).includes('abc');
      return out;
    });
    check('leaving: a paused video starts nothing', r.paused === 'nothing plays inline', r.paused);
    check('leaving: the app is told that a video plays, and not which', r.told === '{"t":"state","playing":true,"mode":"inline"}' && !r.titles, r.told);
    check('leaving: a playing one goes to full screen, and on to the window', r.enter === 'entered fullscreen' && r.opened === 'picture-in-picture true', JSON.stringify(r));
    check('leaving: back in the page, playing, and YouTube heard of none of it', r.back === 'moved inline playing heard 0', r.back);
    check('leaving: his own full screen stays his', r.own === 'fullscreen fullscreen fullscreen heard 1', r.own);
    check('leaving: from his full screen to the window, and back in the page', r.window.startsWith('moved inline'), r.window);
    check('leaving: not left after all, it plays on', r.cut === true && r.stayed === 'moved inline playing' && r.late === 'playing' && r.slow === 'playing', JSON.stringify(r));
    check('leaving: a pause after that stays', r.his === 'paused false' && r.hisBack === 'inline paused', JSON.stringify(r));
    check('leaving: a pause of the system is played on', r.asked === 'asked true', r.asked);
    check('full screen closed: by the swipe it plays on, and a later pause stays', r.swipe === 'playing playing' && r.after === 'paused' && /"was":1,"pauses":2,.*"on":1/.test(r.swipeSaid), JSON.stringify(r));
    check('full screen closed: at the X it plays on', r.x === 'playing' && /"was":1.*"on":1/.test(r.xSaid), r.x + ' ' + r.xSaid);
    check('full screen closed: one paused by hand stays paused', r.hand === 'paused {"t":"closed","was":0}', r.hand);
    check('full screen closed: what the filter or the sleep timer stopped stays stopped', r.filter === 'paused paused' && r.asleep === 'paused' && r.hour === 'paused', JSON.stringify(r));
    check('leaving: the sound-only hour moves no video', r.sound === 'sound only inline', r.sound);
  }

  const listedTerm = cfg.youtube.terms.always[0];
  // ---- a search YouTube corrected ("Showing results for ...") is judged by the words it searched for ----
  for (const [words, app, want] of [['guitar lessons', false, '/results?search_query=typed'], [listedTerm, false, '/results?search_query=' + listedTerm], ['guitar pedals', true, '/results?search_query=guitar+pedals']]) {
    const l = await newPage(browser);
    await l.addInitScript({ content: `window.__asked = []; window.webkit = { messageHandlers: { ytl: { postMessage: (m) => { window.__asked.push(m); return Promise.resolve(${app}); } } } };` });
    await l.addInitScript({ content: `(() => { ${filterScripts} })();` });
    await l.goto('https://m.youtube.com/results?search_query=typed');
    await l.evaluate((w) => { document.body.innerHTML = '<c3-search-query-correction>Showing results for <a href="/results?search_query=' + w.replace(/ /g, '+') + '">' + w + '</a></c3-search-query-correction>'; }, words);
    await l.waitForTimeout(900);
    const at = await l.evaluate(() => location.pathname + location.search);
    check(`a corrected search: ${want === '/results?search_query=typed' ? 'an ordinary one stays' : app ? 'the app\'s own check counts' : 'its words are the address'}`, at === want, at);
    await l.close();
  }

  // ---- a Shorts address goes to YouTube's home (the hide rules' blockPaths, for an address the page changes itself) ----
  const s = await newPage(browser);
  await s.goto('https://m.youtube.com/results?search_query=x');
  await s.evaluate(() => history.pushState({}, '', '/shorts/2H1Xx-nfFpE'));
  let at = '';
  for (let i = 0; i < 30; i++) { at = await s.evaluate(() => location.pathname).catch(() => ''); if (at === '/') break; await s.waitForTimeout(150); }
  check('a Shorts address the page moves to goes to YouTube\'s home', at === '/', at);

  // ---- live, signed out, as an iPhone ----
  if (process.env.LIVE) {
    const ctx = await browser.newContext({ ...pw.devices['iPhone 13'] });
    const live = await ctx.newPage();
    await live.addInitScript({ content: pageScript });
    await live.addInitScript({ content: `(() => { ${filterScripts} })();` });
    const seen = async (q) => {
      await live.goto('https://m.youtube.com/results?search_query=' + encodeURIComponent(q), { waitUntil: 'domcontentloaded' });
      await live.waitForTimeout(7000);
      await live.evaluate(() => scrollTo(0, 1500)); await live.waitForTimeout(2500);
      return live.evaluate(() => {
        // Videos only (the Shorts shelves go whole, counted apart).
        const tiles = [...document.querySelectorAll('ytm-video-with-context-renderer, ytm-compact-video-renderer, ytm-rich-item-renderer')].filter((t) => !t.closest('grid-shelf-view-model, ytm-reel-shelf-renderer'));
        const goneT = tiles.filter((t) => t.closest('[data-ytf-gone], [data-fhr]'));
        const why = goneT.map((t) => (t.closest('[data-ytf-gone]') || t).getAttribute('data-ytf-gone') + ' ' + ((t.querySelector('h3') || {}).textContent || '').trim().slice(0, 60));
        const shortsShelves = [...document.querySelectorAll('grid-shelf-view-model, ytm-reel-shelf-renderer')].filter((g) => g.querySelector('ytm-shorts-lockup-view-model, ytm-reel-item-renderer'));
        const shortsShown = shortsShelves.filter((g) => getComputedStyle(g).display !== 'none').length;
        const tab = [...document.querySelectorAll('ytm-pivot-bar-item-renderer')].find((t) => t.querySelector('.pivot-shorts'));
        return { tiles: tiles.length, gone: goneT.length, judged: (window.__ytFilter || {}).judged, shortsShelves: shortsShelves.length, shortsShown, shortsTab: tab ? getComputedStyle(tab).display : 'absent', hidden: document.hidden, why };
      });
    };
    const plain = await seen('fuzz pedal demo');
    console.log('live, fuzz pedal demo:', JSON.stringify(plain));
    check('live: the filter finds YouTube\'s tiles', plain.tiles >= 5, JSON.stringify(plain));
    check('live: ordinary results stay (at most one in ten goes)', plain.gone <= Math.ceil(plain.tiles / 10), JSON.stringify(plain));
    check('live: no Shorts shelf is shown', plain.shortsShown === 0, JSON.stringify(plain));
    check('live: the Shorts tab is not shown', plain.shortsTab === 'none' || plain.shortsTab === 'absent', JSON.stringify(plain));
    const inScope = await seen('latex catsuit try on haul');
    console.log('live, an in-scope search:', JSON.stringify(inScope));
    check('live: an in-scope search leaves most results blank', inScope.tiles >= 3 && inScope.gone >= Math.floor(inScope.tiles * 0.6), JSON.stringify(inScope));
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
