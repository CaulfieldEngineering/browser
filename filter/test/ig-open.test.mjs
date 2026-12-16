// An opened Instagram post shows what its thumbnail showed (Joe, 2026-12-15: "the chrome instagram is showing the
// thumbnails but then blocking the picture. I need to be able to open the picture if its available", then "its even
// blocking pictures with no people in them").
//   node filter/test/ig-open.test.mjs
// The rule: a picture shown as a thumbnail is shown when its post is opened (the dialog over a profile, and the /p/
// page), unless that picture itself is flagged by the same judges. A flagged picture in the opened post (a carousel's
// other slide, a small picture judged while the dialog opened) is blanked by itself; the post stays. Nothing looser: a
// flagged picture is never shown, one not judged yet stays held, and the feed still hides a post whole.
// A fake judge decides by address, as in the other filter tests: "flag" is suggestive, "fail" cannot be judged, "late"
// cannot be judged at first and then is clean, anything else ("plain", "sky", "gear") is clean. The no-person pictures
// (sky, gear) are clean here as the real classifier's no-person check leaves them (classifier.js, flat-graphics and
// pictures tests); what this test proves is that an opened post never takes them for another picture's verdict.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const pw = require('playwright');
const chromium = pw[process.env.ENGINE || 'chromium'];
const EXT = process.env.EXT; // a built laptop extension: its copies of the shared files are tested instead
const source = (f) => fs.readFileSync(path.join(EXT || shared, f), 'utf8');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const CDN = 'https://scontent-iad3-1.cdninstagram.com/v/t51.2885-15';

const fakeBridge = `(() => {
  globalThis.__igFilterRetry = [150, 300, 450];
  globalThis.__igFilterLate = 600;
  const clean = () => ({ Neutral: .97, Sexy: .01, Porn: 0, Hentai: 0, Drawing: .02, Revealing: .02 });
  const tries = new Map();
  globalThis.IGFilterBridge = {
    calls: [], stats: {},
    stat(name) { this.stats[name] = (this.stats[name] || 0) + 1; },
    classifyUrl(url) {
      this.calls.push(url);
      const name = new URL(url, location.href).pathname.split('/').pop();
      const n = (tries.get(name) || 0) + 1; tries.set(name, n);
      return new Promise((resolve) => setTimeout(() => resolve(
        /fail/.test(name) ? { _error: 'unreadable' } :
        /late/.test(name) && n === 1 ? { _error: 'loading' } :
        /flag/.test(name) || /[?&]judge=flag/.test(url) ? { Sexy: .8, Neutral: .2, Porn: 0, Hentai: 0, Drawing: 0, Revealing: .1 } : clean()
      ), 30));
    },
    classifyData() { return Promise.resolve(clean()); },
    classifyRect() { return Promise.resolve(clean()); },
    warm() {}, width() { return Promise.resolve(2); },
    report() {}, byHand() { return Promise.resolve([]); }, seenOn() { return Promise.resolve(false); }
  };
})();`;
const scripts = [source('filter-config.js'), source('rules.js'), fakeBridge, ...['ig-core.js', 'ig-filter.js', 'ig-tidy.js', 'hide-rules.js', 'hide-engine.js'].map(source)].join('\n;\n');

const img = (id, file, w, h = w, extra = '') => `<img id="${id}" src="${CDN}/${/\.jpg/.test(file) ? file : file + '.jpg'}" style="width:${w}px;height:${h}px;display:block" alt="" ${extra}>`;
const avatar = (u) => `<a href="/${u}/"><img src="${CDN}/plain-av-${u}.jpg" style="width:32px;height:32px" alt="${u}'s profile picture"></a>`;
// A profile grid: the first tile is the post that gets opened (its thumbnail plain-thumb1, or sky-thumb2).
const grid = (thumb) => `<main role="main"><header><h2>gator_club</h2></header><div role="tablist"><a role="tab" href="/gator_club/">Posts</a></div>
  <div id="grid" style="display:flex;flex-wrap:wrap;width:930px">
  <a id="tile1" href="/gator_club/p/POSTONE1/" role="link"><div>${img('thumb', thumb, 300, 400)}</div></a>
  <a id="tile2" href="/gator_club/p/POSTTWO2/" role="link"><div>${img('thumb2', 'plain-thumb-other', 300, 400)}</div></a>
  <a id="tile3" href="/gator_club/p/POSTTHR3/" role="link"><div>${img('thumb3', 'flag-thumb-bad', 300, 400)}</div></a></div></main>`;
// The opened post as Instagram's signed-in desktop lays it out: an article with its header, a carousel of full-size
// slides, the caption and comments (avatars, and a small picture that is put in before it is laid out), the comment
// field. slides: [[id, file], ...].
const post = (slides, opts = {}) => `<article id="opened" style="display:flex;width:1000px">
  <div id="media" style="display:flex;overflow:hidden;width:600px">${slides.map(([id, f]) => `<div style="flex:0 0 600px">${img(id, f, 600, 750)}</div>`).join('')}</div>
  <div style="width:400px"><header>${avatar('gator_club')}<a href="/gator_club/">gator_club</a></header>
    <div>Last night's sky over the lake.</div>
    <ul id="comments" style="display:${opts.hiddenComments ? 'none' : 'block'}">${['c1', 'c2'].map((u) => `<li>${avatar(u)}<a href="/${u}/">${u}</a><span>Great shot</span> <a href="/gator_club/p/POSTONE1/c/1${u}/">1h</a></li>`).join('')}
      <li><img id="icon" src="${CDN}/flag-icon.jpg" style="width:16px;height:16px" alt=""></li></ul>
    <section><span>Like</span></section><a href="/gator_club/p/POSTONE1/"><time>1h</time></a>
    <form><textarea id="field" aria-label="Add a comment…" placeholder="Add a comment…"></textarea><button type="button">Post</button></form></div></article>`;
const dialog = (inner) => `<div role="dialog" id="dlg" style="position:fixed;left:20px;top:20px;z-index:10;background:white">${inner}</div>`;
const feed = (slides) => `<main role="main"><article id="feedpost"><header>${avatar('acct1')}<a href="/acct1/">acct1</a></header>
  <div style="display:flex;overflow:hidden;width:470px">${slides.map(([id, f]) => `<div style="flex:0 0 470px">${img(id, f, 470, 470)}</div>`).join('')}</div>
  <div>Photo from acct1</div><a href="/acct1/p/FEEDONE1/"><time>1h</time></a></article></main>`;

let failed = 0;
const check = (n, ok, x = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${ok ? '' : ' ' + x}`); if (!ok) failed++; };
const browser = await chromium.launch();
try {
  async function open(route, body, { width = 1440, after } = {}) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    await ctx.addInitScript(scripts);
    let html = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">${body}</body></html>`;
    await ctx.route('https://www.instagram.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
    await ctx.route('https://*.cdninstagram.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: png }));
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('https://www.instagram.com' + route);
    if (after) await after(page);
    page.errors = errors;
    return page;
  }
  // Shown: in the page, laid out, visible, not blanked (the same test as the other filter tests).
  const shown = (page, id) => page.evaluate((i) => { const e = document.getElementById(i); if (!e) return false; if (e.closest('[data-igx]') || e.hasAttribute('data-igf-hold')) return false; for (let x = e; x; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false; } return true; }, id);
  const settle = (page, ms = 900) => page.waitForTimeout(ms);
  const states = async (page, ids) => Object.fromEntries(await Promise.all(ids.map(async (i) => [i, await shown(page, i)])));

  // 1. The dialog over a profile: the profile's address changes to the post's, as on the laptop. The thumbnail was
  //    shown; the opened post has its full-size first slide (clean) and a second slide that is flagged.
  {
    const page = await open('/gator_club/', grid('plain-thumb1'));
    await settle(page);
    check('profile: the thumbnail is shown', await shown(page, 'thumb'));
    check('profile: a flagged tile is blank (unchanged)', !(await shown(page, 'thumb3')));
    await page.evaluate((h) => { history.pushState({}, '', '/gator_club/p/POSTONE1/'); document.body.insertAdjacentHTML('beforeend', h); },
      dialog(post([['s1', 'plain-full1'], ['s2', 'flag-full1-slide2']], { hiddenComments: true })));
    await settle(page, 400);
    await page.evaluate(() => { document.getElementById('comments').style.display = 'block'; }); // the comments lay out a moment later
    await settle(page);
    const s = await states(page, ['s1', 's2', 'field', 'thumb', 'icon']);
    check('dialog: the picture its thumbnail showed is shown when opened', s.s1, JSON.stringify(s));
    check('dialog: the flagged second slide is blank by itself', !s.s2, JSON.stringify(s));
    check('dialog: the post stays (not blanked whole)', await page.evaluate(() => !document.getElementById('opened').closest('[data-igx]') && !document.getElementById('opened').hasAttribute('data-igx-media')));
    check('dialog: the comment field stays', s.field, JSON.stringify(s));
    check('dialog: the tile behind it still shows', s.thumb, JSON.stringify(s));
    check('dialog: a small picture laid out late (16 px) is not judged as a photo and takes nothing', s.icon, JSON.stringify(s));
    check('dialog: no page errors', page.errors.length === 0, page.errors.join('; '));
    await page.context().close();
  }
  // 2. The /p/ page itself, a carousel with a flagged slide, and a post of pictures with no person in them (sky, gear).
  {
    const page = await open('/gator_club/p/POSTONE1/', `<main role="main">${post([['s1', 'plain-full1'], ['s2', 'flag-full1-slide2']])}</main>`);
    await settle(page);
    const s = await states(page, ['s1', 's2']);
    check('post page: the clean slide is shown', s.s1, JSON.stringify(s));
    check('post page: the flagged slide is blank', !s.s2, JSON.stringify(s));
    await page.context().close();
  }
  {
    const page = await open('/gator_club/', grid('sky-thumb2'));
    await settle(page);
    check('no person: the sky thumbnail is shown', await shown(page, 'thumb'));
    await page.evaluate((h) => { history.pushState({}, '', '/gator_club/p/POSTONE1/'); document.body.insertAdjacentHTML('beforeend', h); },
      dialog(post([['n1', 'sky-full2'], ['n2', 'gear-full2'], ['n3', 'flag-full2-slide3']], { hiddenComments: true })));
    await settle(page, 300);
    await page.evaluate(() => { document.getElementById('comments').style.display = 'block'; });
    await settle(page);
    const s = await states(page, ['n1', 'n2', 'n3']);
    check('no person: the sky picture opened is shown', s.n1, JSON.stringify(s));
    check('no person: the gear picture opened is shown', s.n2, JSON.stringify(s));
    check('no person: the flagged slide in the same post is blank', !s.n3, JSON.stringify(s));
    await page.context().close();
  }
  {
    // A single no-person picture whose post holds only clean pictures but for a 16 px one put in before it is laid out
    // (the comments open a moment later): that one is not judged as a photo, and the sky picture shows.
    const page = await open('/gator_club/', grid('sky-thumb3'));
    await settle(page);
    await page.evaluate((h) => { history.pushState({}, '', '/gator_club/p/POSTONE1/'); document.body.insertAdjacentHTML('beforeend', h); },
      dialog(post([['k1', 'sky-full3']], { hiddenComments: true })));
    await settle(page, 300);
    await page.evaluate(() => { document.getElementById('comments').style.display = 'block'; });
    await settle(page);
    const s = await states(page, ['k1', 'icon']);
    check('no person, one picture: shown when opened, a small picture laid out late takes nothing', s.k1 && s.icon, JSON.stringify(s));
    check('no person, one picture: the small picture was never sent to the judge', await page.evaluate(() => !IGFilterBridge.calls.some((u) => /flag-icon/.test(u))));
    await page.context().close();
  }
  // 3. Nothing looser.
  {
    // A post whose own picture is flagged: opened, that picture stays blank.
    const page = await open('/gator_club/p/POSTTHR3/', `<main role="main">${post([['b1', 'flag-full-bad']])}</main>`);
    await settle(page);
    check('not looser: a flagged picture opened stays blank', !(await shown(page, 'b1')));
    await page.context().close();
  }
  {
    // The same picture at two sizes (one file name, the size in the query): the thumbnail was judged flagged, its full
    // size here would pass. Opened, it stays blank: never a looser decision than its thumbnail's.
    const page = await open('/gator_club/', grid('plain-thumb1').replace('flag-thumb-bad.jpg', 'same-pic.jpg?judge=flag&amp;stp=s640x640'));
    await settle(page);
    check('same picture: its flagged thumbnail is blank', !(await shown(page, 'thumb3')));
    await page.evaluate((h) => { history.pushState({}, '', '/gator_club/p/POSTTHR3/'); document.body.insertAdjacentHTML('beforeend', h); },
      dialog(post([['m1', 'same-pic.jpg?stp=s1080x1080']])));
    await settle(page);
    check('not looser: the full size of a picture flagged as a thumbnail stays blank when opened', !(await shown(page, 'm1')));
    await page.context().close();
  }
  {
    // Not judged yet: held by itself, shown once judged clean; never judged: held for good. The other slide shows.
    const page = await open('/gator_club/p/POSTONE1/', `<main role="main">${post([['l1', 'plain-full-ok'], ['l2', 'late-full'], ['l3', 'fail-full']])}</main>`);
    await page.waitForTimeout(80);
    const early = await states(page, ['l2', 'l3']);
    check('not looser: a picture not judged yet is not shown', !early.l2 && !early.l3, JSON.stringify(early));
    await settle(page, 2500);
    const s = await states(page, ['l1', 'l2', 'l3']);
    check('opened: a picture judged clean on a later try is shown', s.l2, JSON.stringify(s));
    check('not looser: a picture that cannot be judged stays hidden', !s.l3, JSON.stringify(s));
    check('opened: the clean picture beside them is shown', s.l1, JSON.stringify(s));
    await page.context().close();
  }
  {
    // The feed is unchanged: a post with a flagged slide is hidden whole there.
    const page = await open('/?variant=following', feed([['f1', 'plain-feed1'], ['f2', 'flag-feed2']]));
    await settle(page);
    check('feed unchanged: a post with a flagged slide is hidden whole', await page.evaluate(() => !!document.getElementById('feedpost').closest('[data-igx], [data-igf-gone]')) && !(await shown(page, 'f1')));
    await page.context().close();
  }
} finally {
  await browser.close();
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
