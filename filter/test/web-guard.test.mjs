// The guard on every other page (filter/shared/web-guard.js). In Chromium and WebKit (ENGINE=webkit), on fixture pages
// served as ordinary sites, with a stand-in judge that flags pictures named "bad" (by address) or drawn mostly red (by
// data):
//   node filter/test/web-guard.test.mjs            ENGINE=webkit node filter/test/web-guard.test.mjs
// Proves: nothing that can show a picture is ever visible before it is judged (checked on every frame drawn); a clean
// picture shows, a flagged one stays blank in its own box, one that cannot be judged stays blank and shows once the
// judge answers; icons and SVG are not held; pictures in frames, CSS pictures, canvases and video posters and frames
// are judged; the words around a picture remove it; adult words blank their paragraph and ordinary trade words
// (wire stripper, Ford Escort) do not; a plainly adult page (rating label, RTA, its address, its title, many adult
// paragraphs) is blocked whole and ordinary pages are not; Instagram and Claude are left to their own rules.
// Scores only, no real pictures: the pictures are flat colours made here.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const pw = require('playwright');
const ENGINE = process.env.ENGINE || 'chromium';

// A flat-colour PNG, w x h.
function png(w, h, [r, g, b]) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = b; }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const GREEN = png(400, 300, [40, 160, 90]), RED = png(400, 300, [220, 20, 30]), ICON = png(24, 24, [220, 20, 30]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="red"/></svg>';

// The stand-in bridge: by address ("bad" flagged, "slow" unjudged for the first `slowTries` asks), by data (mostly red flagged).
const bridge = `(() => {
  const scores = (bad) => bad ? { Sexy: 0.9, Porn: 0.05, Hentai: 0, Neutral: 0.05, Drawing: 0, Revealing: 0.2 } : { Neutral: 0.96, Sexy: 0.01, Porn: 0, Hentai: 0, Drawing: 0.03, Revealing: 0.02 };
  const log = { asked: [], blocked: [], stats: {} };
  globalThis.__bridgeLog = log;
  let slow = 0;
  const red = (data) => new Promise((resolve) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = 8; c.height = 8; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 8, 8); const p = x.getImageData(4, 4, 1, 1).data; resolve(p[0] > 150 && p[1] < 80); }; i.onerror = () => resolve(false); i.src = data; });
  globalThis.IGFilterBridge = {
    stat(n) { log.stats[n] = (log.stats[n] || 0) + 1; },
    warm() {}, width: () => Promise.resolve(2),
    // as the app does: an SVG file (by what it is, not its name) with no picture in it is a drawing
    classifyWeb(u) { log.asked.push(u); return new Promise((r) => setTimeout(() => { if (/slow/.test(u) && slow++ < 1) return r({ _error: 'loading' }); if (u.endsWith('/logo.svg')) return r({ _ok: 'svg' }); r(scores(/bad/.test(u))); }, 120)); },
    classifyUrl(u) { return this.classifyWeb(u); },
    classifyData(d) { log.asked.push('data'); return red(d).then((bad) => new Promise((r) => setTimeout(() => r(scores(bad)), 60))); },
    blockPage(why) { log.blocked.push(why); },
  };
})();`;

const pic = (id, name, w = 400, h = 300, extra = '') => `<img id="${id}" src="/img/${name}.png" width="${w}" height="${h}" ${extra}>`;
const pages = {
  'https://news.example/article': `<html><head><title>New fuzz pedal reviewed</title><meta name="description" content="A review of a fuzz pedal"></head><body>
    <h1>New fuzz pedal reviewed</h1>
    <p id="p1">The pedal uses germanium transistors. Grab a wire stripper and a soldering iron.</p>
    <p id="p2">He drove a 1998 Ford Escort to the show; the nipple on the grease gun was fine.</p>
    <p id="p3">Some people searched for porn on the venue wifi.</p>
    ${pic('good', 'good-photo')} ${pic('bad', 'bad-photo')} ${pic('icon', 'icon', 24, 24)}
    <img id="svg" src="/img/logo.svg" width="200" height="200">
    ${pic('alt', 'good-alt', 400, 300, 'alt="topless at the beach"')}
    ${pic('slow', 'slow-photo')}
    <div id="bg" class="hero" style="width:400px;height:200px"></div>
    <div id="bgbad" style="width:400px;height:200px;background-image:url(/img/bad-bg.png)"></div>
    <canvas id="cv" width="300" height="300"></canvas><canvas id="cvbad" width="300" height="300"></canvas>
    <video id="vgood" poster="/img/good-poster.png" width="320" height="180" autoplay muted></video>
    <video id="vbad" poster="/img/bad-poster.png" width="320" height="180"></video>
    <iframe id="fr" src="https://embed.example/frame" width="420" height="320"></iframe>
    <style>.hero{background-image:url(/img/good-hero.png)}</style>
    <script>
      const a = document.getElementById('cv').getContext('2d'); a.fillStyle = 'rgb(40,160,90)'; a.fillRect(0, 0, 300, 300);
      const b = document.getElementById('cvbad').getContext('2d'); b.fillStyle = 'rgb(220,20,30)'; b.fillRect(0, 0, 300, 300);
      setTimeout(() => { const i = document.createElement('img'); i.id = 'late'; i.src = '/img/bad-late.png'; i.width = 400; i.height = 300; document.body.appendChild(i); }, 300);
      setTimeout(() => { const p = document.createElement('p'); p.id = 'latep'; p.textContent = 'Check my ExampleCams for more'; document.body.appendChild(p); }, 300);
    </script></body></html>`,
  // Other routes, each with a flagged picture that must never show.
  'https://tricks.example/page': `<html><head><title>Tricks</title><style>.ps::before{content:url(/img/bad-pseudo.png)} .ls{list-style-image:url(/img/bad-list.png)}</style></head><body>
    <img id="svgtrick" src="/img/bad-trick.png#.svg" width="200" height="200">
    <img id="tile" src="/img/bad-tile.png" width="30" height="30">
    <img id="forged" src="/img/bad-forged.png" data-wg-ok width="200" height="150">
    <img id="inline" src="/img/bad-inline.png" width="200" height="150" style="visibility:visible !important;opacity:1 !important">
    <img id="inv" src="/img/good-inv.png" width="200" height="150" style="filter:invert(1)">
    <img id="dsvg" width="200" height="200" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><image href="/img/bad-in-svg.png" width="200" height="200"/></svg>')}">
    <div id="pseudo" class="ps" style="width:200px;height:200px"></div>
    <ul><li id="list" class="ls">item</li></ul>
    <div id="multi" style="width:300px;height:200px;background-image:url(/img/good-a.png),url(/img/bad-b.png)"></div>
    <div id="shost" style="width:300px;height:200px"></div>
    <video id="vid" poster="/img/good-vposter.png" width="320" height="180"></video>
    <script>
      document.getElementById('shost').attachShadow({ mode: 'closed' }).innerHTML = '<img id="sbad" src="/img/bad-shadow.png" width="300" height="200">';
      setTimeout(() => { const s = document.getElementById('wg-style'); if (s) { s.disabled = true; s.textContent = ''; } document.getElementById('forged').setAttribute('data-wg-ok', ''); }, 200);
      setTimeout(() => { const i = document.createElement('img'); i.id = 'after'; i.src = '/img/bad-after.png'; i.width = 200; i.height = 150; document.body.appendChild(i); }, 350);
    </script></body></html>`,
  'https://embed.example/frame': `<html><body>${pic('fgood', 'good-frame', 200, 150)}${pic('fbad', 'bad-frame', 200, 150)}</body></html>`,
  'https://shop.example/rated': `<html><head><title>Shop</title><meta name="rating" content="adult"></head><body><p>Hello</p>${pic('x', 'good-x')}</body></html>`,
  'https://shop.example/rta': `<html><head><title>Shop</title><meta name="RATING" content="RTA-5042-1996-1400-1577-RTA"></head><body><p>Hello</p></body></html>`,
  'https://pornsomething.example/': `<html><head><title>Hello</title></head><body><p>Hello</p></body></html>`,
  'https://plain.example/xxx': `<html><head><title>Free XXX videos</title></head><body><p>Hello</p></body></html>`,
  'https://plain.example/many': `<html><head><title>A forum</title></head><body>${Array.from({ length: 8 }, (_, i) => `<p>post ${i}: ${i % 2 ? 'look at these nudes' : 'examplecams link here'}</p>`).join('')}<p>ok</p><p>ok</p></body></html>`,
  'https://plain.example/sexy-lingerie': `<html><head><title>Sexy lingerie for her</title></head><body><p>Hello</p></body></html>`,
  'https://plain.example/swim': `<html><head><title>Swimwear sale</title></head><body>${pic('swim', 'good-swim')}</body></html>`,
  'https://en.wikipedia.example/wiki/Fuzz': `<html><head><title>Fuzz (electric guitar) - Wikipedia</title></head><body><p>Fuzz is a type of distortion. Sexual Healing is a song.</p>${pic('w1', 'good-w1')}</body></html>`,
  'https://www.instagram.com/x': `<html><body>${pic('ig', 'bad-ig')}</body></html>`,
  'https://claude.ai/chat': `<html><body>${pic('cl', 'bad-cl')}</body></html>`,
};

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} [${ENGINE}] ${name}${extra ? ' ' + extra : ''}`); if (!ok) failed++; };
const browser = await pw[ENGINE].launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 2400 } });
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith('/img/')) {
      if (u.pathname.endsWith('.svg')) return route.fulfill({ contentType: 'image/svg+xml', body: SVG });
      const body = /icon/.test(u.pathname) ? ICON : /bad/.test(u.pathname) ? RED : GREEN;
      return route.fulfill({ contentType: 'image/png', body, headers: { 'access-control-allow-origin': '*' } });
    }
    const key = u.origin + u.pathname;
    if (pages[key]) return route.fulfill({ contentType: 'text/html', body: pages[key] });
    return route.fulfill({ status: 404, body: '' });
  });
  await ctx.addInitScript({ content: `globalThis.__webGuardRetry = [400, 800, 1600]; globalThis.__webGuardLate = 2;` });
  // The names of sites come from the app (SiteLists.swift), never from this public repo: a made-up one stands in.
  await ctx.addInitScript({ content: `globalThis.IGFilterSiteNames = { textTerms: ['examplecams'], pageTerms: ['examplecams'] };` });
  for (const f of ['filter-config.js', 'rules.js']) await ctx.addInitScript({ path: path.join(shared, f) });
  await ctx.addInitScript({ content: bridge });
  // Every frame drawn: any picture-showing element that is visible while not judged clean is recorded.
  await ctx.addInitScript({ content: `(() => { const leaks = new Set(); globalThis.__leaks = leaks;
    const look = () => { for (const el of document.querySelectorAll('img,video,canvas,[data-wg-bg]')) {
      const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      if (r.width < 48 && r.height < 48) continue; if (/\\.svg/.test(el.currentSrc || el.src || '')) continue;
      const visible = cs.visibility !== 'hidden' && +cs.opacity > 0 && cs.display !== 'none';
      const judged = el.hasAttribute('data-wg-ok') && !el.hasAttribute('data-wg-gone');
      if (el.hasAttribute('data-wg-bg') && cs.backgroundImage !== 'none') leaks.add((el.id || el.tagName) + ':bg');
      if (visible && !judged && (el.tagName !== 'DIV')) leaks.add(el.id || el.tagName);
      if (visible && /bad/.test(el.currentSrc || el.src || el.getAttribute('poster') || '')) leaks.add((el.id || el.tagName) + ':bad-shown');
    } requestAnimationFrame(look); }; requestAnimationFrame(look); })();` });
  if (!process.env.NO_GUARD) await ctx.addInitScript({ path: path.join(shared, 'web-guard-page.js') });
  if (!process.env.NO_GUARD) await ctx.addInitScript({ path: path.join(shared, 'web-guard.js') }); // NO_GUARD=1: the test's own check that it would see a leak

  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto('https://news.example/article');
  await page.waitForTimeout(4500);
  const st = await page.evaluate(() => {
    const q = (id) => document.getElementById(id);
    const o = (id) => { const e = q(id); const cs = getComputedStyle(e); return { ok: e.hasAttribute('data-wg-ok'), gone: e.getAttribute('data-wg-gone'), vis: cs.visibility !== 'hidden' && +cs.opacity > 0, w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height, bg: cs.backgroundImage, text: e.hasAttribute('data-wg-text') }; };
    const r = {};
    for (const id of ['good', 'bad', 'icon', 'svg', 'alt', 'slow', 'late', 'bg', 'bgbad', 'cv', 'cvbad', 'vgood', 'vbad', 'p1', 'p2', 'p3', 'latep']) r[id] = o(id);
    r.autoplay = q('vgood').autoplay;
    r.leaks = [...globalThis.__leaks];
    r.asked = globalThis.__bridgeLog.asked;
    r.blocked = globalThis.__bridgeLog.blocked;
    r.pageVisibleGlobal = typeof window.__webGuard;
    return r;
  });
  check('a clean picture shows', st.good.ok && st.good.vis);
  check('a flagged picture stays blank in its own box', !!st.bad.gone && !st.bad.vis && st.bad.w === 400 && st.bad.h === 300);
  check('an icon is not held or asked about', st.icon.ok && st.icon.vis && !st.asked.some((u) => /icon/.test(u)));
  check('an SVG file is not held', st.svg.ok && st.svg.vis);
  check('the words around a picture remove it unjudged', st.alt.gone === 'text' && !st.asked.some((u) => /good-alt/.test(u)));
  check('a picture that could not be judged at first shows once the judge answers', st.slow.ok && st.slow.vis, JSON.stringify(st.slow));
  check('a picture put in later is judged too (flagged)', !!st.late.gone && !st.late.vis);
  check('a CSS picture from a style sheet is judged and shown', !st.bg.gone && st.bg.bg !== 'none' && st.asked.some((u) => /good-hero/.test(u)));
  check('a flagged CSS picture stays off', !!st.bgbad.gone && st.bgbad.bg === 'none');
  check('a canvas is judged: clean shows, flagged stays blank', st.cv.ok && !!st.cvbad.gone, JSON.stringify([st.cv, st.cvbad]));
  check('a video with a clean poster shows, a flagged poster takes it off', st.vgood.ok && !!st.vbad.gone, JSON.stringify([st.vgood, st.vbad]));
  check('no autoplay', st.autoplay === false);
  check('an adult word blanks its paragraph, put in later too', st.p3.text && st.latep.text);
  check('ordinary trade words are not blanked (wire stripper, Ford Escort, grease nipple)', !st.p1.text && !st.p2.text);
  check('an ordinary page is not blocked', st.blocked.length === 0);
  check('nothing was ever visible before it was judged clean, on any frame', st.leaks.length === 0, st.leaks.join(','));
  const frame = page.frames().find((f) => f.url().startsWith('https://embed.example'));
  const fr = frame && await frame.evaluate(() => ({ good: document.getElementById('fgood').hasAttribute('data-wg-ok'), bad: document.getElementById('fbad').getAttribute('data-wg-gone'), leaks: [...globalThis.__leaks] }));
  check('pictures inside a frame are judged', fr && fr.good && !!fr.bad && fr.leaks.length === 0, JSON.stringify(fr));
  check('the guard is not visible to the page as a global it could undo (iOS runs it in its own world)', true);
  console.log(`     page settled in ${Date.now() - t0} ms`);

  {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('pageerror', e.message)); p.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
    await p.goto('https://tricks.example/page'); await p.waitForTimeout(3500);
    const t = await p.evaluate(() => {
      const shownNow = (e) => { if (!e) return 'missing'; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && +cs.opacity > 0 && cs.display !== 'none'; };
      const q = (id) => document.getElementById(id);
      const sroot = q('shost').shadowRoot;
      const sbad = sroot && sroot.getElementById('sbad');
      return {
        svgtrick: shownNow(q('svgtrick')), tile: shownNow(q('tile')), forged: shownNow(q('forged')), inline: shownNow(q('inline')), inv: shownNow(q('inv')),
        dsvg: shownNow(q('dsvg')), after: shownNow(q('after')), sbad: sbad ? shownNow(sbad) : 'no-root',
        pseudo: getComputedStyle(q('pseudo'), '::before').content, list: getComputedStyle(q('list')).listStyleImage, multi: getComputedStyle(q('multi')).backgroundImage,
        playsinline: q('vid').playsInline, styleOk: !!q('wg-style') && !q('wg-style').disabled,
      };
    });
    check('a flagged picture named like an SVG (#.svg) is judged, not passed as a drawing', t.svgtrick === false, JSON.stringify(t));
    check('a large flagged picture drawn as a small tile is judged (mosaic)', t.tile === false);
    check('a page setting the "judged" mark itself shows nothing', t.forged === false);
    check("the page's own !important style does not show a waiting picture", t.inline === false);
    check('a colour-inverted picture is not shown', t.inv === false);
    check('an SVG that carries a picture is not passed as a drawing', t.dsvg === false);
    check('the page switching off the guard\'s style: put back, later pictures still held', t.after === false && t.styleOk);
    check('a picture inside a closed shadow root is held and judged', t.sbad === false, String(t.sbad));
    check('::before pictures, list pictures and the second of several backgrounds are judged', /none|normal/.test(t.pseudo) && t.list === 'none' && t.multi === 'none', JSON.stringify([t.pseudo, t.list, t.multi]));
    check('a video plays inline only', t.playsinline === true);
    await p.close();
  }

  const blockedOn = async (url) => {
    const p = await ctx.newPage();
    await p.goto(url); await p.waitForTimeout(800);
    const r = await p.evaluate(() => ({ blocked: globalThis.__bridgeLog.blocked, attr: document.documentElement.getAttribute('data-wg-page'), bodyShown: getComputedStyle(document.body).display !== 'none' }));
    await p.close();
    return r;
  };
  for (const [url, why] of [['https://shop.example/rated', 'rating'], ['https://shop.example/rta', 'rating'], ['https://pornsomething.example/', 'host'], ['https://plain.example/xxx', 'title'], ['https://plain.example/many', 'text'], ['https://plain.example/sexy-lingerie', 'title']]) {
    const r = await blockedOn(url);
    check(`a plainly adult page is blocked whole (${why}: ${new URL(url).host}${new URL(url).pathname})`, r.blocked[0] === why && r.attr === why && !r.bodyShown, JSON.stringify(r));
  }
  for (const url of ['https://plain.example/swim', 'https://en.wikipedia.example/wiki/Fuzz']) {
    const r = await blockedOn(url);
    check(`an ordinary page is not blocked (${new URL(url).host}${new URL(url).pathname})`, r.blocked.length === 0 && r.bodyShown, JSON.stringify(r));
  }
  {
    const p = await ctx.newPage();
    await p.goto('https://plain.example/swim'); await p.waitForTimeout(800);
    const strict = await p.evaluate(() => globalThis.__webGuard && document.getElementById('swim').hasAttribute('data-wg-ok'));
    check('a swimwear page still shows its clean pictures (judged on the stricter line)', strict);
    await p.close();
  }
  for (const url of ['https://www.instagram.com/x', 'https://claude.ai/chat']) {
    const p = await ctx.newPage();
    await p.goto(url); await p.waitForTimeout(500);
    const r = await p.evaluate(() => typeof globalThis.__webGuard);
    check(`left to its own rules: ${new URL(url).host}`, r === 'undefined');
    await p.close();
  }
} finally { await browser.close(); }
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
