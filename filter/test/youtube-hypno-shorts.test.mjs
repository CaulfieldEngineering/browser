// YouTube, 2026-12-04. Joe: "anything pertaining to "hypno" "hypnosis" "hypno asmr" needs to be added to the youtube
// filter. Not to be confused with meditation." Then: "and we can actually just remote SHorts" (remove Shorts).
//   node filter/test/youtube-hypno-shorts.test.mjs
// Proves, with the laptop's signed config (filter/config/filter-config.json) and the code defaults:
//   - hypnosis in any spelling goes (titles, channel names, descriptions: a tile's text); meditation, breathwork,
//     mindfulness, plain ASMR and trance music stay; "sleep hypnosis" goes and "sleep meditation" stays.
//   - on a page built like YouTube's, every Shorts shelf, Shorts tile, the Shorts guide entry, the channel Shorts tab and
//     the Shorts search chip are hidden, ordinary videos stay, and a /shorts/ address goes to YouTube's home.
// The pages are not YouTube's live markup: they prove the rules, not that YouTube still uses these element names.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared');
const cfg = JSON.parse(fs.readFileSync(path.join(here, '..', 'config', 'filter-config.json'), 'utf8'));
let failed = 0;
const check = (n, ok, x = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} ${ok ? '' : x}`); if (!ok) failed++; };

// ---- the text judge: the config the laptop runs, and the code defaults ----
const ctx = { globalThis: {} };
vm.runInNewContext(fs.readFileSync(path.join(shared, 'youtube-filter.js'), 'utf8'), ctx);
const Y = ctx.globalThis.YouTubeRules;
const judges = { config: Y.compile(Y.merge(Y.DEFAULTS, cfg.youtube).terms), defaults: Y.compile(Y.DEFAULTS.terms) };

const GONE = [
  'Sleep hypnosis for deep rest', 'Hypno ASMR', 'hypnosis asmr: you will relax', 'ASMR Hypnosis trigger words', 'Hypnotic voice ASMR',
  'You are becoming hypnotized', 'Hypnotise yourself in 5 minutes', 'Stage hypnotist picks volunteers', 'Hypnotherapy session for confidence',
  'Self-hypnosis for sleep', 'HYPNOSIS', '#hypno', 'asmrhypnosis 1 hour', 'Erotic hypnosis', 'Trance induction for beginners',
  'Trance-induction script', 'induction into a deep trance', 'ASMR trance for sleep', 'Deep trance ASMR', 'trance triggers',
  'Mind control ASMR roleplay', 'ASMR mind-control', 'Guided meditation and hypnosis for sleep', 'Hipnosis para dormir',
  // a tile's text is its title, channel name and description snippet together
  'Relax with me tonight HypnoVoice Studio 12K views', 'Calm evening routine Whisper Lab a soothing hypnotic induction to help you drift',
];
const SHOWN = [
  'Guided meditation for sleep', 'Sleep meditation 8 hours', '10 minute breathwork for anxiety', 'Mindfulness meditation for beginners',
  'Body scan meditation', 'Yoga nidra for deep rest', 'ASMR tapping and whispering', 'ASMR cooking sounds', 'ASMR for sleep: rain and soft spoken',
  'Uplifting trance classics mix 2026', 'Trance music essentials', 'Psytrance live set', 'Induction cooktop review', 'Mathematical induction explained',
  'Electromagnetic induction lab', 'Fuzz pedal demo', 'Mixing kick and bass'
];
for (const [name, T] of Object.entries(judges)) {
  for (const s of GONE) check(`${name}: goes: "${s}"`, !!Y.sexualText(s, T), String(Y.sexualText(s, T)));
  for (const s of SHOWN) check(`${name}: stays: "${s}"`, !Y.sexualText(s, T), String(Y.sexualText(s, T)));
}
check('sleep hypnosis goes and sleep meditation stays', !!Y.sexualText('sleep hypnosis', judges.config) && !Y.sexualText('sleep meditation', judges.config));

// ---- the hide rules: every Shorts rule survives the checker the signer and the extension use ----
const hctx = { globalThis: {} };
vm.runInNewContext(fs.readFileSync(path.join(shared, 'hide-rules.js'), 'utf8'), hctx);
const HR = hctx.globalThis.FilterHideRules;
const yt = cfg.hideRules.sites['youtube.com'];
const kept = HR.clean(cfg.hideRules).sites['youtube.com'] || {};
for (const k of ['selectors', 'buttons', 'blockPaths']) check(`hide rules: every youtube.com ${k} entry is kept`, (yt[k] || []).length > 0 && (yt[k] || []).every((s) => (kept[k] || []).includes(s)), JSON.stringify(kept[k]));
check('the youtube feature is on for youtube.com and the hide rules everywhere', cfg.features.youtube.on && cfg.features.hideRules.on && cfg.features.hideRules.sites.includes('*'));

// ---- the page ----
const require = createRequire(process.env.PLAYWRIGHT_FROM || 'C:/Users/Joe/Documents/GitHub/blocks/package.json');
const { chromium } = require('playwright');
const tile = (id, href, title) => `<ytd-rich-item-renderer id="${id}"><a href="${href}"><img width="320" height="180"></a><h3><a id="video-title">${title}</a></h3></ytd-rich-item-renderer>`;
const home = `<!doctype html><body>
  <div id="guide-wrap" role="navigation"><ytd-guide-renderer><ytd-guide-entry-renderer id="g-home"><a href="/" title="Home">Home</a></ytd-guide-entry-renderer>
    <ytd-guide-entry-renderer id="g-shorts"><a id="endpoint" href="/shorts/" title="Shorts"><span>Shorts</span></a></ytd-guide-entry-renderer>
    <ytd-guide-entry-renderer id="g-subs"><a href="/feed/subscriptions" title="Subscriptions">Subscriptions</a></ytd-guide-entry-renderer></ytd-guide-renderer>
    <ytd-mini-guide-renderer><ytd-mini-guide-entry-renderer id="m-shorts" aria-label="Shorts"><a href="/shorts/">Shorts</a></ytd-mini-guide-entry-renderer>
    <ytd-mini-guide-entry-renderer id="m-home" aria-label="Home"><a href="/">Home</a></ytd-mini-guide-entry-renderer></ytd-mini-guide-renderer></div>
  <nav id="nav2"><ytd-mini-guide-renderer><ytd-mini-guide-entry-renderer id="m-shorts-text"><a id="endpoint" role="tab"><yt-icon></yt-icon><span class="title">Shorts</span></a></ytd-mini-guide-entry-renderer>
    <ytd-guide-entry-renderer id="g-shorts-title"><a id="endpoint" title="Shorts"><yt-formatted-string>Shorts</yt-formatted-string></a></ytd-guide-entry-renderer>
    <ytd-mini-guide-entry-renderer id="m-subs" aria-label="Subscriptions"><a href="/feed/subscriptions">Subscriptions</a></ytd-mini-guide-entry-renderer>
    <yt-chip-cloud-chip-renderer id="nav-chip-shorts"><chip-shape><button title="Shorts">Shorts</button></chip-shape></yt-chip-cloud-chip-renderer></nav>
  <div id="chips"><yt-chip-cloud-chip-renderer id="chip-all"><chip-shape><button title="All">All</button></chip-shape></yt-chip-cloud-chip-renderer>
    <yt-chip-cloud-chip-renderer id="chip-shorts"><chip-shape><button title="Shorts">Shorts</button></chip-shape></yt-chip-cloud-chip-renderer>
    <yt-chip-cloud-chip-renderer id="chip-videos"><chip-shape><button title="Videos">Videos</button></chip-shape></yt-chip-cloud-chip-renderer></div>
  <div id="tabs"><yt-tab-shape id="tab-videos" tab-title="Videos" role="tab">Videos</yt-tab-shape><yt-tab-shape id="tab-shorts" tab-title="Shorts" role="tab">Shorts</yt-tab-shape>
    <tp-yt-paper-tab id="ptab-shorts"><a href="/@chan/shorts">Shorts</a></tp-yt-paper-tab><tp-yt-paper-tab id="ptab-live"><a href="/@chan/streams">Live</a></tp-yt-paper-tab></div>
  <div id="contents">
    ${tile('v1', '/watch?v=v1', 'Fuzz face clone build')}
    ${tile('s1', '/shorts/s1', 'One weird pedal trick')}
    <ytd-rich-section-renderer id="sec-shorts"><ytd-rich-shelf-renderer is-shorts><h2>Shorts</h2>
      <ytm-shorts-lockup-view-model-v2 id="lk1"><a href="/shorts/a1">Short one</a></ytm-shorts-lockup-view-model-v2>
      <ytm-shorts-lockup-view-model-v2 id="lk2"><a href="/shorts/a2">Short two</a></ytm-shorts-lockup-view-model-v2></ytd-rich-shelf-renderer></ytd-rich-section-renderer>
    <ytd-rich-section-renderer id="sec-news"><ytd-rich-shelf-renderer><h2>Breaking news</h2>${tile('n1', '/watch?v=n1', 'Market update')}</ytd-rich-shelf-renderer></ytd-rich-section-renderer>
    ${tile('v2', '/watch?v=v2', 'Delay pedal shootout')}
  </div>
  <div id="results"><ytd-video-renderer id="r1"><a href="/watch?v=r1">Tube screamer mods</a></ytd-video-renderer>
    <ytd-video-renderer id="r2"><a href="/shorts/r2">Shorts result</a></ytd-video-renderer>
    <ytd-reel-shelf-renderer id="reel-shelf"><ytd-reel-item-renderer id="ri1"><a href="/shorts/ri1">Reel</a></ytd-reel-item-renderer></ytd-reel-shelf-renderer>
    <grid-shelf-view-model id="grid-shorts"><ytm-shorts-lockup-view-model id="gl1"><a href="/shorts/gl1">Grid short</a></ytm-shorts-lockup-view-model></grid-shelf-view-model>
    <yt-lockup-view-model id="lv1"><a href="/watch?v=lv1">A long video</a></yt-lockup-view-model>
    <yt-lockup-view-model id="lv2"><a href="/shorts/lv2">A short as a lockup</a></yt-lockup-view-model></div>
  <div id="secondary"><ytd-compact-video-renderer id="c1"><a href="/watch?v=c1">Reverb explained</a></ytd-compact-video-renderer>
    <ytd-compact-video-renderer id="c2"><a href="/shorts/c2">Sidebar short</a></ytd-compact-video-renderer></div>
</body>`;
const GONE_IDS = ['g-shorts', 'm-shorts', 'm-shorts-text', 'g-shorts-title', 'chip-shorts', 'tab-shorts', 'ptab-shorts', 's1', 'sec-shorts', 'r2', 'reel-shelf', 'grid-shorts', 'lv2', 'c2'];
// (2026-12-04, later: the guide sits in YouTube's navigation, which the filter never touches; the Shorts entries are the
// one exception, and anything else in a navigation, even a Shorts chip, stays: nav-chip-shorts)
const SHOWN_IDS = ['g-home', 'g-subs', 'm-home', 'm-subs', 'nav-chip-shorts', 'chip-all', 'chip-videos', 'tab-videos', 'ptab-live', 'v1', 'sec-news', 'n1', 'v2', 'r1', 'lv1', 'c1'];
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.route('https://www.youtube.com/**', (r) => r.fulfill({ contentType: 'text/html', body: home }));
  await page.addInitScript({ path: path.join(shared, 'hide-rules.js') });
  await page.addInitScript((c) => { const HR = globalThis.FilterHideRules; globalThis.__filterHideRules = HR.fromConfig(c.hideRules, c.tuning); }, cfg);
  await page.addInitScript({ path: path.join(shared, 'hide-engine.js') });
  await page.goto('https://www.youtube.com/');
  await page.waitForTimeout(2200);
  const seen = await page.evaluate((ids) => Object.fromEntries(ids.map((id) => { const e = document.getElementById(id); let hidden = false; for (let x = e; x; x = x.parentElement) if (getComputedStyle(x).display === 'none') hidden = true; return [id, hidden]; })), [...GONE_IDS, ...SHOWN_IDS]);
  for (const id of GONE_IDS) check(`Shorts hidden: ${id}`, seen[id] === true);
  for (const id of SHOWN_IDS) check(`stays: ${id}`, seen[id] === false);
  for (const u of ['https://www.youtube.com/shorts/abc123', 'https://www.youtube.com/shorts/', 'https://www.youtube.com/shorts']) {
    await page.goto(u); await page.waitForTimeout(1500);
    check(`a Shorts address goes to the home page: ${u}`, new URL(page.url()).pathname === '/', page.url());
  }
  await page.goto('https://www.youtube.com/watch?v=v1'); await page.waitForTimeout(1500);
  check('a watch page stays where it is', new URL(page.url()).pathname === '/watch', page.url());
} finally { await browser.close(); }
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
