// Trying tightens it (filter/shared/attempt-lock.js), in Chromium and WebKit (ENGINE=webkit):
//   node filter/test/attempt-lock.test.mjs        ENGINE=webkit node filter/test/attempt-lock.test.mjs
// Proves: in the hour every picture, video, canvas and background picture is gone and the quiet line says until when; on
// YouTube the video keeps playing with its picture not drawn, thumbnails gone, the line says audio only; the meter shows
// the count ("1 of 3"), the warning at the step before, and the dot its color, grey when the count was not read; the end of the hour puts the page back; dwell is
// sent once after the mini PC's seconds on a flagged address, a flagged profile, a covered post and a big hidden picture
// at the middle; never on a feed where the filter hid pictures, never on an ordinary page; nothing is sent while the page
// is hidden. The app side (state in, dwell out) is a stand-in, as the iPhone app's bridge answers.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const pw = require('playwright');
const ENGINE = process.env.ENGINE || 'chromium';
const script = fs.readFileSync(path.join(shared, 'attempt-lock.js'), 'utf8');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
// The stand-in app: the rules match one made-up word; the bridge logs what the page sends and answers "lock".
const stub = (state) => `(() => {
  globalThis.__sent = [];
  globalThis.IGFilterRules = { namedWord: (t) => /zzflagword/i.test(t), firstAny: (k, t) => (/zzflagterm/i.test(t) ? 'x' : null) };
  globalThis.__appState = ${JSON.stringify(state)};
  // What the app would answer from now on (the page asks every two seconds), and at once.
  globalThis.__app = (s) => { Object.assign(globalThis.__appState, s); globalThis.__attemptLockSet(globalThis.__appState); };
  globalThis.webkit = { messageHandlers: { igf: { postMessage: (m) => { globalThis.__sent.push(m); return Promise.resolve(m.op === 'lock' ? { ...globalThis.__appState } : true); } } } };
})();`;

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} [${ENGINE}] ${name}${ok ? '' : ' ' + extra}`); if (!ok) failed++; };

const browser = await pw[ENGINE].launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const pageHtml = (body) => `<!doctype html><html><head><title>t</title></head><body style="margin:0">${body}</body></html>`;
const ORDINARY = pageHtml(`<h1>Fuzz pedal build</h1><p>Words about a pedal.</p><img id="i1" src="/p.png" width="300" height="200"><div id="bg" style="width:200px;height:100px;background-image:url(/p.png)"></div><canvas id="c" width="100" height="50"></canvas><video id="v" width="300" height="150" muted loop></video>`);
await ctx.route(/^https:\/\/[^/]+\/p\.png/, (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
const pages = new Map();
await ctx.route(/^https:\/\/(news\.example|www\.youtube\.com|www\.instagram\.com)\//, (r) => {
  const u = new URL(r.request().url());
  if (u.pathname === '/p.png') return r.fulfill({ contentType: 'image/png', body: PNG });
  r.fulfill({ contentType: 'text/html', body: pages.get(u.pathname + u.search) || ORDINARY });
});

async function open(url, state) {
  const page = await ctx.newPage();
  await page.addInitScript(stub(state));
  await page.addInitScript(script);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(400);
  return page;
}
const line = (p) => p.evaluate(() => { const a = globalThis.__attemptLockLine ? globalThis.__attemptLockLine() : ''; const h = document.querySelector('[data-attempt-line]'); return h && h.getAttribute('aria-label') !== a ? 'mismatch' : a; });
const vis = (p, sel, prop) => p.evaluate(([s, pr]) => { const e = document.querySelector(s); return e ? getComputedStyle(e)[pr] : null; }, [sel, prop]);
const until = new Date(Date.now() + 45 * 60e3).toISOString();
const clock = new Date(until).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

// ---- text only ----------------------------------------------------------------------------------------------------
{
  const p = await open('https://news.example/article', { locked: true, until, count: 0, limit: 3, warn: false, dwellSec: 20 });
  check('text only: a picture is not shown', (await vis(p, '#i1', 'visibility')) === 'hidden');
  check('text only: a background picture is gone', (await vis(p, '#bg', 'backgroundImage')) === 'none');
  check('text only: a canvas is not shown', (await vis(p, '#c', 'visibility')) === 'hidden');
  check('text only: a video is gone', (await vis(p, '#v', 'display')) === 'none');
  check('text only: the words stay', (await vis(p, 'h1', 'visibility')) === 'visible');
  const l = await line(p);
  check('text only: the line says until when', l === `Text only until ${clock}`, JSON.stringify(l));
  check('text only: the state was asked of the app', (await p.evaluate(() => __sent.some((m) => m.op === 'lock'))));
  // A page that rebuilds itself puts a picture back: still not shown.
  await p.evaluate(() => { const i = document.createElement('img'); i.id = 'late'; i.src = '/p.png'; document.body.appendChild(i); });
  check('text only: a picture added later is not shown', (await vis(p, '#late', 'visibility')) === 'hidden');
  // The end of the hour: everything back, no line.
  await p.evaluate(() => __app({ locked: false, until: null, count: 0, warn: false }));
  await p.waitForTimeout(1200);
  check('after the hour: the picture shows again', (await vis(p, '#i1', 'visibility')) === 'visible');
  check('after the hour: the words no longer say so', !/until/.test(await line(p)));
  // The page's own clock moved on does not end the hour: the app keeps the clock (by the mini PC's time).
  await p.evaluate(() => __app({ locked: true, until: new Date(Date.now() - 1000).toISOString() }));
  await p.waitForTimeout(300);
  check("the page's clock does not end the hour", (await vis(p, '#i1', 'visibility')) === 'hidden');
  await p.evaluate(() => __app({ locked: false, until: null }));
  await p.close();
}

// ---- audio only on YouTube ----------------------------------------------------------------------------------------
{
  pages.set('/watch?v=abc', pageHtml(`<div id="movie_player"><video id="v" width="320" height="180" muted loop></video></div><yt-image><img id="thumb" src="/p.png"></yt-image><h1>Fuzz pedal demo</h1>`));
  const p = await open('https://www.youtube.com/watch?v=abc', { locked: true, until, count: 0, limit: 3, warn: false, dwellSec: 20 });
  check('audio only: the video is in the page (it keeps playing)', (await vis(p, '#v', 'display')) !== 'none');
  check('audio only: its picture is not drawn', (await vis(p, '#v', 'opacity')) === '0');
  check('audio only: thumbnails are not shown', (await vis(p, '#thumb', 'visibility')) === 'hidden');
  const paused = await p.evaluate(async () => { const v = document.getElementById('v'); v.play = v.play || (() => {}); const was = v.paused; await new Promise((r) => setTimeout(r, 1200)); return { was, now: v.paused, calls: 0 }; });
  check('audio only: nothing pauses the video', paused.was === paused.now);
  check('audio only: no picture in picture', await p.evaluate(() => document.getElementById('v').disablePictureInPicture === true));
  const l = await line(p);
  check('audio only: the line says audio only', l === `Audio only until ${clock}`, JSON.stringify(l));
  await p.close();
}

// ---- the meter and the warning ------------------------------------------------------------------------------------
{
  const p = await open('https://news.example/a', { locked: false, until: null, count: 0, limit: 3, warn: false, dwellSec: 20, age: 1 });
  check('meter: zero', (await line(p)) === '0 of 3');
  await p.evaluate(() => __app({ count: 1, limit: 3, warn: false }));
  check('meter: the count', (await line(p)) === '1 of 3', await line(p));
  await p.evaluate(() => __app({ count: 2, limit: 3, warn: true }));
  check('meter: the warning one step before', (await line(p)) === "One more: text only for an hour", await line(p));
  check('meter: the picture still shows before the hour', (await vis(p, '#i1', 'visibility')) === 'visible');
  await p.evaluate(() => __app({ count: 0, warn: false }));
  check('meter: back to zero when the count falls off', (await line(p)) === '0 of 3');
  await p.close();
  const y = await open('https://www.youtube.com/watch?v=abc', { locked: false, count: 2, limit: 3, warn: true, dwellSec: 20, age: 1 });
  check("meter: YouTube's warning says audio only", (await line(y)) === "One more: audio only for an hour", await line(y));
  await y.close();
}

// ---- the dot -------------------------------------------------------------------------------------------------------
{
  const dot = (p) => p.evaluate(() => { const h = document.querySelector('[data-attempt-line]'); if (!h) return null; const r = h.getBoundingClientRect(); return { state: h.dataset.dot, left: r.left, w: r.width, h: r.height, bottom: innerHeight - r.bottom, events: getComputedStyle(h).pointerEvents }; });
  const base = { locked: false, until: null, count: 0, limit: 3, warn: false, dwellSec: 20 };
  const p = await open('https://news.example/a', base);
  check('dot: a state with no word of when it was read is a grey ring, never green', (await dot(p)).state === 'none', JSON.stringify(await dot(p)));
  const now = async (s) => { await p.evaluate((x) => __app(x), s); return (await dot(p)).state; };
  check('dot: green at zero, really read', (await now({ age: 2 })) === 'green');
  check('dot: grey when the reading is old', (await now({ age: 200 })) === 'none');
  check('dot: grey when never read (app)', (await now({ age: -1 })) === 'none');
  check('dot: yellow above zero', (await now({ age: 2, count: 1 })) === 'yellow');
  check('dot: yellow above zero below the warning, another limit', (await now({ count: 3, limit: 5 })) === 'yellow');
  check('dot: red at the step before', (await now({ count: 2, limit: 3, warn: true })) === 'red');
  check('dot: red when a run of searches is one short', (await now({ count: 1, limit: 3, warn: true })) === 'red');
  check('dot: and its words say one more search', (await line(p)) === 'One more search: text only for an hour', await line(p));
  const at = new Date(Date.now() - 60e3).toISOString(), said = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  check('dot: black in the hour, though the reading is old', (await now({ locked: true, until, count: 0, warn: false, age: 9999, counted: { kind: 'profile', at } })) === 'black');
  check('dot: its words name the kind and the time', (await line(p)) === `Text only until ${clock}. Counted: a profile page at ${said}`, await line(p));
  await now({ counted: { kind: 'some words', at } });
  check('dot: an unknown kind is never shown', (await line(p)) === `Text only until ${clock}`, await line(p));
  const d = await dot(p);
  check('dot: 10 px at the bottom left, above the tab bars on the phone, never clickable', d.w === 10 && d.h === 10 && d.left === 10 && d.bottom === 60 && d.events === 'none', JSON.stringify(d));
  await p.close();
}

// ---- dwell --------------------------------------------------------------------------------------------------------
const dwellState = { locked: false, until: null, count: 0, limit: 3, warn: false, dwellSec: 5 };
const dwells = (p) => p.evaluate(() => __sent.filter((m) => m.op === 'attempt' && m.kind === 'dwell').length);
{
  const p = await open('https://news.example/search?q=zzflagword+pictures', dwellState);
  await p.waitForTimeout(3500);
  check('dwell: not before its seconds', (await dwells(p)) === 0);
  await p.waitForTimeout(3000);
  check('dwell: sent after its seconds on a flagged address', (await dwells(p)) === 1);
  await p.waitForTimeout(6000);
  check('dwell: sent once for the same page', (await dwells(p)) === 1);
  await p.close();
}
{
  pages.set('/someone/', pageHtml('<main><h2>profile</h2></main>'));
  const p = await open('https://www.instagram.com/someone/', dwellState);
  await p.evaluate(() => document.documentElement.setAttribute('data-igf-account', 'bio'));
  await p.waitForTimeout(6500);
  check('dwell: a profile the filter flagged', (await dwells(p)) === 1);
  await p.close();
}
{
  pages.set('/p/ABC/', pageHtml('<style>[data-igx]{visibility:hidden}</style><main><article data-igx="1" style="width:390px;height:844px"><img src="/p.png" style="width:100%;height:100%"></article></main>'));
  const p = await open('https://www.instagram.com/p/ABC/', dwellState);
  await p.waitForTimeout(6500);
  check('dwell: a post the filter blanked (invisible, as the filter leaves it), at the middle', (await dwells(p)) === 1);
  await p.close();
}
{
  // A feed: 50 hidden pictures, scrolled past, one hidden right at the middle the whole time. Never an attempt.
  const posts = Array.from({ length: 50 }, (_, i) => `<article data-igf-gone="1" style="height:300px">${i}</article><article style="height:200px"><p>friend ${i}</p></article>`).join('');
  pages.set('/?variant=following', pageHtml(`<main>${posts}</main>`));
  const p = await open('https://www.instagram.com/?variant=following', dwellState);
  for (let i = 0; i < 7; i++) { await p.mouse.wheel(0, 400); await p.waitForTimeout(500); }
  await p.waitForTimeout(3500);
  check('dwell: never on a feed where the filter hid pictures', (await dwells(p)) === 0);
  await p.close();
}
{
  pages.set('/gallery', pageHtml('<style>[data-wg-gone]{visibility:hidden !important;opacity:0 !important}</style><div style="height:100px">x</div><img data-wg-gone="1" src="/p.png" style="display:block;width:390px;height:700px">'));
  const p = await open('https://news.example/gallery', dwellState);
  await p.waitForTimeout(6500);
  check('dwell: a big picture the guard hid (invisible), at the middle', (await dwells(p)) === 1);
  await p.close();
}
{
  pages.set('/small', pageHtml('<p style="height:380px">reading</p><img data-wg-gone="1" src="/p.png" style="width:120px;height:80px"><p>more</p>'));
  const p = await open('https://news.example/small', dwellState);
  await p.waitForTimeout(6500);
  check('dwell: not for a small hidden picture in an article', (await dwells(p)) === 0);
  await p.close();
}
{
  const p = await open('https://news.example/pedals', dwellState);
  await p.waitForTimeout(6500);
  check('dwell: never on an ordinary page', (await dwells(p)) === 0);
  await p.close();
}
{
  pages.set('/watch?v=flag', pageHtml('<div id="movie_player"><video></video></div>'));
  const p = await open('https://www.youtube.com/watch?v=flag', dwellState);
  await p.evaluate(() => { globalThis.__ytFilter = { watch: { id: '/watch?v=flag', why: 'text', channel: 'x' } }; });
  await p.waitForTimeout(6500);
  check('dwell: a YouTube video the filter flagged', (await dwells(p)) === 1);
  await p.close();
}
{
  const p = await open('https://news.example/search?q=zzflagterm', dwellState);
  // Hidden (another tab in front, the app in the background): the seconds do not run.
  await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true }); });
  await p.waitForTimeout(6500);
  check('dwell: not while the page is hidden', (await dwells(p)) === 0);
  await p.close();
}

await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
