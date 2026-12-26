// The Instagram app's stories: a "Stories" row on the Following feed opens Instagram's regular home, where only its own row
// of stories can be seen; stories play and close as Instagram does it, checked like every other picture. Local pages only.
//   ENGINE=webkit node filter/test/ig-stories.test.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared'), own = path.join(here, '..', '..', 'ios', 'Instagram');
const require = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../../.build/playwright/package.json', import.meta.url));
const engine = process.env.ENGINE || 'webkit';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const CDN = 'https://scontent-iad3-1.cdninstagram.com/v/t51.2885-15';

// One page as Instagram has it: the regular home draws its row and suggested posts, Following its posts and no row, a
// story takes the whole screen with four buttons that have no names (a phone's), and closing goes to "/".
const html = (o) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>html,body{margin:0}button{font:inherit}</style></head><body>
<div id="app"></div><nav style="position:fixed;bottom:0;height:48px;width:100%;background:#eee"><a id="home" href="/">Home</a></nav>
<script>
  const app = document.getElementById('app'), CDN = '${CDN}', O = ${JSON.stringify(o)};
  window.asked = 0; window.seenPosts = 0; window.log = []; window.boot = Math.random();
  const post = (n) => '<article><header>acct' + n + '</header><img src="' + CDN + '/plain-' + n + '.jpg" style="width:390px;height:400px;display:block"><a href="/p/POST' + n + 'x/"><time>1h</time></a></article>';
  const feed = (name) => '<div id="vroot"><div id="vlist" style="padding-top:0px;padding-bottom:0px">' + [1,2,3,4,5,6].map((i) => '<div>' + post(name + i) + '</div>').join('') + '</div></div>';
  const tray = '<div class="t"><div${o.unnamed ? '' : ' data-pagelet="story_tray"'}><div style="overflow-x:auto;display:flex;height:100px">' + ['Your story','amy','bob','cat'].map((n) => '<div><button class="ring" data-n="' + n + '"><img src="' + CDN + '/plain-ring-' + n + '.jpg" style="width:66px;height:66px"><span>' + n + '</span></button></div>').join('') + '</div></div></div>';
  // the stories in the order they play
  const S = [['amy','plain-s1'],['brand','plain-ad','Sponsored'],['bob','flag-s2'],['bob','plain-s3'],['stranger','plain-s4','Follow'],['cat','plain-s5']];
  let at = 0;
  function draw() {
    const v = new URLSearchParams(location.search).get('variant');
    if (location.pathname.startsWith('/stories/')) {
      const [who, pic, mark] = S[at]; log.push(who + ':' + pic);
      app.innerHTML = '<section style="position:fixed;inset:0;background:#000;color:#fff"><header><a href="/' + who + '/">' + who + '</a> ' + (mark === 'Follow' ? '<button>Follow</button>' : mark ? '<span>' + mark + '</span>' : '') + '</header><img id="pic" src="' + CDN + '/' + pic + '.jpg" style="width:390px;height:640px;display:block"><div class="zone" role="button" tabindex="0"><button class="p"></button><button class="p"></button><button class="n"></button><button class="n"></button></div><button id="close" aria-label="Close">x</button></section>';
      for (const b of app.querySelectorAll('.n')) b.onclick = () => { at++; if (at >= S.length) return shut(); history.replaceState({}, '', '/stories/' + S[at][0] + '/' + at + '/'); draw(); };
      for (const b of app.querySelectorAll('.p')) b.onclick = () => { at = Math.max(0, at - 1); draw(); };
      document.getElementById('close').onclick = shut;
      return;
    }
    if (location.pathname !== '/') { app.innerHTML = '<main>a profile</main>'; return; }
    if (v === 'following') { app.innerHTML = '<main><header style="height:44px">Following</header>' + feed('f') + '</main>'; return; }
    app.innerHTML = '<main><header style="height:44px">Instagram</header><div>' + (O.noTray ? '' : tray) + '<div>Suggested for you</div>' + feed('SUGGESTED') + '</div></main>';
    for (const b of app.querySelectorAll('.ring')) b.onclick = () => { at = Math.max(0, S.findIndex((s) => s[0] === b.dataset.n)); history.pushState({}, '', '/stories/' + S[at][0] + '/' + at + '/'); draw(); };
  }
  function shut() { history.pushState({}, '', '/?variant=home'); draw(); }
  addEventListener('popstate', draw);
  addEventListener('scroll', () => { window.asked++; }, true);
  // every frame: is anything of the suggested feed, or a story that must not be, on screen?
  (function watch() {
    if (location.pathname === '/' && new URLSearchParams(location.search).get('variant') !== 'following')
      for (const el of document.querySelectorAll('article, main > header')) { const r = el.getBoundingClientRect(); let o = 1; for (let x = el; x; x = x.parentElement) o *= +getComputedStyle(x).opacity; if (r.height && o > 0) window.seenPosts++; }
    if (location.pathname.startsWith('/stories/')) { const p = document.getElementById('pic'), s = document.querySelector('section'); if (p && /ad\\.jpg|s2\\.jpg|s4\\.jpg/.test(p.src) && getComputedStyle(s).opacity !== '0' && getComputedStyle(p).visibility !== 'hidden' && getComputedStyle(p).opacity !== '0') window.bad = (window.bad || []).concat(p.src.split('/').pop()); }
    requestAnimationFrame(watch);
  })();
  setTimeout(draw, ${o.slow || 30});
</script></body></html>`;
const bridge = `window.notes = []; globalThis.IGFilterBridge = { stat(n) { if (/^note-stor/.test(n)) window.notes.push(n.slice(5)); }, diag() {}, report() {}, byHand: async () => [], seenOn: async () => true,
  classifyUrl: (u) => new Promise((r) => setTimeout(() => r(/flag/.test(u) ? { Sexy: 0.8, Neutral: 0.2, Porn: 0, Hentai: 0, Drawing: 0, Revealing: 0.1 } : { Neutral: 0.97, Sexy: 0.01, Porn: 0, Hentai: 0, Drawing: 0.02, Revealing: 0.02 }), 60)),
  classifyData: async () => ({ Neutral: 0.99, Sexy: 0, Porn: 0, Hentai: 0, Drawing: 0, Revealing: 0.01 }) };`;
let failed = 0;
const check = (name, ok, extra) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ' ' + JSON.stringify(extra)}`); if (!ok) failed++; };
const browser = await require('playwright')[engine].launch();
async function open(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const loads = [];
  await ctx.route('https://www.instagram.com/**', async (r) => { loads.push(r.request().url().replace('https://www.instagram.com', '')); if (/variant=home/.test(r.request().url())) await new Promise((ok) => setTimeout(ok, 1500)); /* a slow network */ r.fulfill({ contentType: 'text/html; charset=utf-8', body: html(o) }); });
  await ctx.route(/cdninstagram\.com/, (r) => r.fulfill({ contentType: 'image/png', body: png }).catch(() => {}));
  const add = (dir, f) => ctx.addInitScript({ content: fs.readFileSync(path.join(dir, f), 'utf8') });
  await add(own, 'ig-app-page.js'); await ctx.addInitScript({ content: bridge });
  for (const f of ['ig-app.js', 'ig-stories.js', 'ig-fold.js']) await add(own, f);
  for (const f of ['filter-config.js', 'rules.js', 'ig-core.js', 'ig-filter.js', 'ig-tidy.js', 'hide-rules.js']) await add(shared, f);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check('no page error', false, String(e)));
  await page.goto('https://www.instagram.com/?variant=following');
  await page.waitForSelector('#igapp-stories');
  return { ctx, page, loads };
}
const TRAY = 'html[data-igapp-tray-in] [data-igapp-tray] .ring';
for (const unnamed of [false, true]) {
  const { ctx, page, loads } = await open({ unnamed, slow: 400 });
  const tag = unnamed ? 'row without its name' : 'row';
  check(`${tag}: ours is above the first post`, await page.evaluate(() => { const b = document.getElementById('igapp-stories').getBoundingClientRect(), a = document.querySelector('article').getBoundingClientRect(); return b.height === 48 && b.bottom <= a.top + 1 && b.top >= 44; }));
  await page.click('#igapp-stories'); await page.waitForSelector(TRAY); await page.waitForTimeout(500);
  check(`${tag}: the regular home, opened once`, loads.join() === '/?variant=following,/?variant=home', loads);
  check(`${tag}: Instagram's row can be seen and nothing else`, await page.evaluate(() => { const vis = (e) => !!e && e.getBoundingClientRect().height > 0; return vis(document.querySelector('.ring')) && ![...document.querySelectorAll('article, main header, #vroot')].some(vis) && !/Suggested/.test(document.querySelector('main').innerText); }));
  await page.evaluate(() => { scrollTo(0, 5); dispatchEvent(new Event('scroll')); }); await page.waitForTimeout(100);
  check(`${tag}: no scroll reaches its feed`, await page.evaluate(() => window.asked === 0));
  await page.click('.ring[data-n="amy"]'); await page.waitForTimeout(500);
  check(`${tag}: a story opens and stays`, await page.evaluate(() => location.pathname === '/stories/amy/0/' && getComputedStyle(document.getElementById('pic')).visibility === 'visible' && !document.documentElement.hasAttribute('data-igapp-skip')));
  await page.evaluate(() => document.querySelector('.n').click()); await page.waitForTimeout(1500);
  check(`${tag}: next passes the ad and the hidden story, one by one, and stops at the next good one`, await page.evaluate(() => S[at][1] === 'plain-s3' && log.join() === 'amy:plain-s1,brand:plain-ad,bob:flag-s2,bob:plain-s3'), await page.evaluate(() => [log, location.href]));
  await page.evaluate(() => document.querySelector('.p').click()); await page.waitForTimeout(1500);
  check(`${tag}: back from there goes on to a good story, not out`, await page.evaluate(() => S[at][1] === 'plain-s3'), await page.evaluate(() => log));
  await page.evaluate(() => document.querySelector('.n').click()); await page.waitForTimeout(1200);
  check(`${tag}: a story the page offers to follow is passed`, await page.evaluate(() => S[at][1] === 'plain-s5'), await page.evaluate(() => log));
  check(`${tag}: nothing of an ad, a hidden story or a stranger was seen`, await page.evaluate(() => !window.bad), await page.evaluate(() => window.bad));
  await page.evaluate(() => { history.pushState({}, '', '/cat/'); draw(); }); await page.waitForTimeout(300); await page.evaluate(() => { history.pushState({}, '', '/stories/cat/9/'); at = 4; draw(); }); await page.waitForTimeout(700);
  check(`${tag}: a story opened from a profile after that is not passed`, await page.evaluate(() => S[at][0] === 'stranger'));
  await page.evaluate(() => { window.bad = null; });
  await page.click('#close'); await page.waitForSelector(TRAY); await page.waitForTimeout(1200);
  check(`${tag}: closed, back on the row, no suggested post in any frame`, await page.evaluate(() => location.pathname === '/' && window.seenPosts === 0 && document.documentElement.hasAttribute('data-igapp-tray-in')), await page.evaluate(() => [location.href, window.seenPosts]));
  await page.goBack(); await page.waitForTimeout(700); // the story, then the row again
  check(`${tag}: Back is a story or the row, never the suggested feed`, await page.evaluate(() => window.seenPosts === 0));
  while (new URL(page.url()).pathname !== '/') { await page.goBack(); await page.waitForTimeout(200); } await page.waitForSelector(TRAY);
  await page.click('#home'); await page.waitForURL('**/?variant=following'); await page.waitForSelector('#igapp-stories');
  check(`${tag}: Home is the Following feed`, loads.length === 3, loads);
  await page.goBack(); await page.waitForTimeout(1500);
  check(`${tag}: Back to the row from the feed shows only the row`, await page.evaluate(() => window.seenPosts === 0 && (location.search === '?variant=following' || !!document.querySelector('[data-igapp-tray]'))), page.url());
  await ctx.close();
}
{ // the regular home reached any other way
  const { ctx, page, loads } = await open();
  await page.goto('https://www.instagram.com/?variant=home').catch(() => {}); await page.waitForURL('**/?variant=following');
  check('the regular home opened any other way goes to Following', true);
  await page.goto('https://www.instagram.com/?variant=home#stories').catch(() => {}); await page.waitForURL('**/?variant=following');
  check('and so does its own address without a tap (the app opened again on it)', true);
  await page.waitForSelector('#igapp-stories'); await page.evaluate(() => { history.pushState({}, '', '/'); draw(); });
  await page.waitForURL('**/?variant=following'); check('and so does Instagram changing the address', loads.length <= 7, loads);
  await page.waitForSelector('#igapp-stories'); await page.evaluate(() => { history.pushState({}, '', '/amy/'); draw(); }); await page.waitForTimeout(300);
  check('no row of ours on a profile', await page.evaluate(() => !document.getElementById('igapp-stories')));
  await page.evaluate(() => { history.pushState({}, '', '/stories/amy/0/'); at = 4; draw(); }); await page.waitForTimeout(800);
  check('a story opened from a profile is not passed for its Follow button', await page.evaluate(() => S[at][0] === 'stranger' && location.pathname.startsWith('/stories/')));
  await page.click('#close'); await page.waitForURL('**/?variant=following'); check('and closes to Following', true);
  await ctx.close();
}
{ // no row there
  const { ctx, page, loads } = await open({ noTray: true });
  await page.click('#igapp-stories'); await page.waitForURL('**/?variant=home**'); await page.waitForTimeout(1500);
  check('no row found: nothing is shown meanwhile', await page.evaluate(() => window.seenPosts === 0 && +getComputedStyle(document.querySelector('main')).opacity === 0));
  await page.waitForURL('**/?variant=following', { timeout: 20000 }); await page.waitForSelector('article'); await page.waitForTimeout(700);
  check('then the feed as it was, without our row', await page.evaluate(() => !document.getElementById('igapp-stories')) && loads.length === 3, loads);
  await ctx.close();
}
await browser.close();
console.log(failed ? `${engine}: ${failed} FAILED` : `${engine}: all passed`);
process.exitCode = failed ? 1 : 0;
