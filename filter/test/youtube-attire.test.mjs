// YouTube thumbnails: revealing clothing on women (Joe, 2026-12-04, of a techno DJ mix card whose thumbnail shows a woman
// in a sheer lace corset top: "and however we can block this. Not the DJ element, but just its a little promiscuous, so I
// want the filter to catch it."; then a goth DJ mix whose thumbnail shows a woman in a red corset in a red-lit club).
//   node filter/test/youtube-attire.test.mjs
// Proves:
//   - the signed config runs the revealing feature on youtube.com, as YouTube's own picture question (thumbnails.attire),
//     with Instagram's gymwear line still off there (thumbnails.revealing null: fitness and sport stay, his 2026-11-19 spec);
//   - on a page built like YouTube's, a card whose thumbnail the judge's Attire share puts over the line goes whatever its
//     title, and DJ, gym, gear and tutorial cards stay; with the revealing feature off for the page, nothing goes for it;
//   - on the real judge's numbers for public YouTube thumbnails (fixtures/pictures/youtube-attire.json: numbers and a
//     hand label only, no picture and no address), at the config's line: both of Joe's cards and their dark and red-lit
//     copies go, most of the clearly revealing ones go, and no more than a few ordinary ones; made-up gear and text
//     cards all stay.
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

// ---- the config ----
const ctx = { globalThis: {} };
vm.runInNewContext(fs.readFileSync(path.join(shared, 'youtube-filter.js'), 'utf8'), ctx);
const Y = ctx.globalThis.YouTubeRules;
const merged = Y.merge(Y.DEFAULTS, cfg.youtube || {});
const rv = cfg.features.revealing;
check('config: the revealing feature is on everywhere, youtube.com not excepted', rv.on === true && rv.sites.includes('*') && !(rv.except || []).some((s) => /youtube/.test(s)), JSON.stringify(rv));
check('config: YouTube uses its own picture question (attire) and not the gymwear line', typeof merged.thumbnails.attire === 'number' && merged.thumbnails.attire > 0 && merged.thumbnails.attire < 1 && merged.thumbnails.revealing === null, JSON.stringify(merged.thumbnails));
const LINE = merged.thumbnails.attire;

// ---- the judge's numbers ----
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'pictures', 'youtube-attire.json'), 'utf8'));
const old = (s) => (s.Porn || 0) + (s.Hentai || 0) >= merged.thumbnails.line.explicit || (s.Sexy || 0) >= merged.thumbnails.line.sexy || (s.Porn || 0) + (s.Hentai || 0) + (s.Sexy || 0) >= merged.thumbnails.line.combined;
const gone = (s) => old(s) || (s.Attire || 0) >= LINE;
for (const k of fx.joe) check(`Joe's card goes: ${k.label} (${k.light})`, gone(k.scores), JSON.stringify(k.scores));
const rate = (rows) => rows.filter((r) => gone(r.scores)).length / Math.max(1, rows.length);
const plain = fx.pictures.filter((p) => p.light === 'as published');
const bad = plain.filter((p) => p.label === 'revealing'), fine = plain.filter((p) => p.label === 'ordinary');
const badAll = fx.pictures.filter((p) => p.label === 'revealing');
check(`revealing thumbnails go: ${(rate(bad) * 100).toFixed(0)}% (${bad.length}), with dark and red-lit copies ${(rate(badAll) * 100).toFixed(0)}% (at least 80%, and 65% with the copies)`, rate(bad) >= 0.8 && rate(badAll) >= 0.65);
const newlyGone = fine.filter((p) => !old(p.scores) && (p.scores.Attire || 0) >= LINE);
check(`ordinary thumbnails the new question takes: ${newlyGone.length} of ${fine.length} (at most 2%)`, newlyGone.length / fine.length <= 0.02, JSON.stringify(newlyGone.map((p) => p.what)));
check('no ordinary gear, tutorial or made-up text card goes for its picture', fx.pictures.filter((p) => p.label === 'ordinary' && /gear|tutorial|made-up/.test(p.what) && (p.scores.Attire || 0) >= LINE).length === 0);

// ---- the page ----
const require = createRequire(process.env.PLAYWRIGHT_FROM || 'C:/Users/Joe/Documents/GitHub/blocks/package.json');
const { chromium } = require('playwright');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const CARDS = [['c1', 'corset', 'HIGH ENERGY TECHNO MIX | Two DJs'], ['c2', 'corset', "Gothic Dance & EBM Mix Inside Dracula's Castle"],
  ['d1', 'dj', 'Melodic techno DJ set at sunrise'], ['g1', 'gym', '30 min beginner yoga'], ['p1', 'gear', 'Fuzz pedal demo'], ['t1', 'plain', 'How to mix vocals']];
const tile = ([id, kind, title]) => `<ytd-rich-item-renderer id="${id}" style="display:block;width:360px;height:260px"><a href="/watch?v=${id}" style="display:block;width:360px;height:202px"><img src="https://i.ytimg.com/vi/${kind}-${id}/hq720.jpg" style="width:360px;height:202px"></a><h3><a id="video-title" href="/watch?v=${id}">${title}</a></h3></ytd-rich-item-renderer>`;
const body = `<!doctype html><body><div id="contents">${CARDS.map(tile).join('')}</div></body>`;
const browser = await chromium.launch({ headless: true });
try {
  for (const revealingOn of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 2000 } });
    await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ contentType: 'image/png', body: png }));
    await page.route('https://www.youtube.com/**', (r) => r.fulfill({ contentType: 'text/html', body }));
    await page.addInitScript(([yt, on]) => {
      // the device's judge: scores as the real one gives for each kind (fixtures above)
      const S = { corset: { Porn: 0, Hentai: 0, Sexy: 0.01, Neutral: 0.98, Drawing: 0, Revealing: 0.58, Attire: 0.99 },
        dj: { Porn: 0.01, Hentai: 0, Sexy: 0.01, Neutral: 0.97, Drawing: 0, Revealing: 0.3, Attire: 0.2 },
        gym: { Porn: 0.05, Hentai: 0, Sexy: 0.2, Neutral: 0.7, Drawing: 0, Revealing: 0.85, Attire: 0.3 },
        gear: { Porn: 0.01, Hentai: 0, Sexy: 0, Neutral: 0.9, Drawing: 0.05, Revealing: 0.01, Attire: 0.01 },
        plain: { Porn: 0.01, Hentai: 0, Sexy: 0, Neutral: 0.95, Drawing: 0.02, Revealing: 0.02, Attire: 0.02 } };
      globalThis.IGFilterBridge = { classifyUrl: async (u) => S[/\/vi\/(\w+)-/.exec(u)[1]], stat: () => {} };
      globalThis.FilterFeature = (name) => name !== 'revealing' || on;
      globalThis.__youtubeConfig = yt;
    }, [cfg.youtube, revealingOn]);
    await page.addInitScript({ path: path.join(shared, 'youtube-filter.js') });
    await page.goto('https://www.youtube.com/');
    await page.waitForTimeout(3000);
    const st = await page.evaluate((ids) => Object.fromEntries(ids.map((id) => [id, getComputedStyle(document.getElementById(id)).visibility === 'hidden' || document.getElementById(id).hasAttribute('data-ytf-gone') ? 'gone' : 'shown'])), CARDS.map((c) => c[0]));
    if (revealingOn) {
      check('page: both corset cards go though their titles are plain music titles', st.c1 === 'gone' && st.c2 === 'gone', JSON.stringify(st));
      check('page: a DJ, a yoga class, a pedal demo and a tutorial stay', st.d1 === 'shown' && st.g1 === 'shown' && st.p1 === 'shown' && st.t1 === 'shown', JSON.stringify(st));
    } else check('page: with the revealing feature off for the page, the attire question takes nothing', Object.values(st).every((v) => v === 'shown'), JSON.stringify(st));
    await page.close();
  }
} finally { await browser.close(); }
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
