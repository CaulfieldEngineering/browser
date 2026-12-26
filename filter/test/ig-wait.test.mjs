// How long the screen waits while the Following feed is scrolled, and for what: posts not there yet, a picture still
// loading or being checked, a hidden post not folded yet. It fails when hidden posts stand
// as empty screens, or when more is asked of Instagram than the posts shown need (ig-feed-page.mjs is the feed).
//   ENGINE=webkit node filter/test/ig-wait.test.mjs [mix|rows|both]
// The mixes are the ones the phone counted on 2026-12-26: "mix" 57 in 100 hidden and a few rows; "rows" nearly every
// post seen before. The server answers in 900 ms, a picture takes 250 ms (six at a time), the judge 250 ms to fetch and
// 180 ms to look, three at a time; a post of an earlier visit, hidden ones too, is answered from its kept scores at once, as
// the app does (206 of 300 answers on the phone).
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PATTERNS, feed, bridge } from './ig-feed-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared'), own = path.join(process.env.OWN || path.join(here, '..', '..', 'ios', 'Instagram'));
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const SERVER = +(process.env.SERVER || 900), SECONDS = 40;
PATTERNS.phone = '(i) => [1,2,4,5,7,9,11].includes(i % 12)';
const MIXES = { mix: { seen: '(i) => i % 12 === 3 || i < 12' }, rows: { seen: '(i) => i < 96' } };
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${extra}`); if (!ok) failed++; };
const browser = await require('playwright')[process.env.ENGINE || 'webkit'].launch();
const judge = `classifyUrl: (() => { let busy = 0; const q = [], done = new Set(); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lane = async (f) => { if (busy >= 3) await new Promise((r) => q.push(r)); busy++; try { return await f(); } finally { busy--; const n = q.shift(); if (n) n(); } };
  return async (u) => { globalThis.__judged = (globalThis.__judged || 0) + 1; if (!done.has(u) && !(KEPT)(+(u.match(/vf(\\d+)/) || [0, 0])[1])) { await sleep(250); await lane(() => sleep(180)); done.add(u); }
    return /flag/.test(u) ? { Sexy: 0.8, Neutral: 0.2, Porn: 0, Hentai: 0, Drawing: 0, Revealing: 0.1 } : { Neutral: 0.97, Sexy: 0.01, Porn: 0, Hentai: 0, Drawing: 0.02, Revealing: 0.02 }; }; })(),`;
const probe = `globalThis.__w = { posts: 0, picture: 0, blank: 0, unjudged: 0, all: 0, empty: 0 }; globalThis.__log = []; (() => { let t = performance.now(), last = '';
  const look = () => { const now = performance.now(), dt = now - t; t = now; const H = innerHeight; let ready = 0, pic = 0, blank = 0, unjudged = 0, bottom = 0;
    for (const a of document.querySelectorAll('article')) { const r = (a.closest('[data-igapp-fold]') || a).getBoundingClientRect(), h = Math.max(0, Math.min(H, r.bottom) - Math.max(44, r.top)); bottom = Math.max(bottom, r.bottom); if (!h) continue;
      if (a.className === 'flag') { if (r.height > 60) { if (a.hasAttribute('data-igx')) blank += h; else unjudged += h; } continue; }
      if (a.hasAttribute('data-igapp-row')) { ready += h; continue; }
      const i = a.querySelector('.pic'); if (i.complete && i.naturalWidth && !i.hasAttribute('data-igf-hold')) ready += h; else pic += h; }
    const s = document.documentElement, short = bottom < H; __w.all += dt; if (ready < H * 0.5) { __w.empty += dt; if (short) __w.posts += dt; else if (unjudged > Math.max(pic, blank)) __w.unjudged += dt; else if (blank > pic) __w.blank += dt; else __w.picture += dt; }
    const f = globalThis.feedState ? feedState() : null, k = f ? [f.items, f.fetching, short, blank > 200 ? 'BLANK' : '', unjudged > 200 ? 'UNJ' : '', Math.round(scrollY)>0?'':'top'].join() : ''; if (k !== last) { last = k; __log.push([Math.round(now), k]); }
    requestAnimationFrame(look); }; requestAnimationFrame(look); })();`;
for (const mix of process.argv[2] && process.argv[2] !== 'both' ? [process.argv[2]] : Object.keys(MIXES)) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 } });
  await ctx.route('https://www.instagram.com/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: feed({ pattern: 'phone', total: 600, wait: SERVER }) }));
  let busy = 0, pictures = 0; const line = [];
  await ctx.route(/cdninstagram\.com/, async (r) => { pictures++; if (busy >= 6) await new Promise((ok) => line.push(ok)); busy++; await new Promise((ok) => setTimeout(ok, 250)); busy--; const n = line.shift(); if (n) n(); await r.fulfill({ contentType: 'image/png', body: png }).catch(() => {}); });
  await ctx.addInitScript(`if (!localStorage.getItem('igapp.seen.v1')) localStorage.setItem('igapp.seen.v1', JSON.stringify(Object.fromEntries([...Array(600).keys()].filter((i) => (${MIXES[mix].seen})(i) && !(${PATTERNS.phone})(i)).map((i) => ['VFEED' + i + 'x', Date.now() - 864e5]))));`);
  const add = (dir, f) => ctx.addInitScript({ content: fs.readFileSync(path.join(dir, f), 'utf8') });
  await add(own, 'ig-app-page.js'); await ctx.addInitScript({ content: bridge.replace(/classifyUrl:[\s\S]*?, 40\)\),/, () => judge.replace('KEPT', MIXES[mix].seen)) });
  await add(own, 'ig-app.js'); await add(own, 'ig-fold.js');
  for (const f of ['filter-config.js', 'rules.js', 'ig-core.js', 'ig-filter.js', 'ig-tidy.js', 'hide-rules.js']) await add(shared, f);
  await ctx.addInitScript(probe);
  const page = await ctx.newPage(); await page.goto('https://www.instagram.com/?variant=following'); await page.mouse.move(200, 500);
  const t0 = Date.now();
  while (Date.now() - t0 < SECONDS * 1000) { for (let i = 0; i < 16; i++) { await page.mouse.wheel(0, 35); await page.waitForTimeout(14); } await page.waitForTimeout(650); }
  const r = await page.evaluate(() => ({ w: __w, log: __log, s: feedState(), judged: globalThis.__judged }));
  // From posts arriving to the next asking, while the end of the feed is in sight.
  const idle = []; let since = 0; for (const [t, k] of r.log) { const [, f, short] = k.split(','); if (f === 'true') { if (since) idle.push(t - since); since = 0; } else if (short === 'true') { since = since || t; } else since = 0; }
  const s = (ms) => (ms / 1000).toFixed(1);
  console.log(`${mix}: of ${s(r.w.all)} s the screen was mostly empty ${s(r.w.empty)} s: posts not there ${s(r.w.posts)}, picture ${s(r.w.picture)}, being checked ${s(r.w.unjudged)}, hidden not folded ${s(r.w.blank)}; ${r.s.asked} requests, ${r.s.items} posts, ${pictures} pictures, ${r.judged} judged; idle at the end before asking ${idle.length} times, ${idle.reduce((a, b) => a + b, 0)} ms: ${idle.join(' ')}`);
  check(`${mix}: hidden posts do not stand as an empty screen`, r.w.blank < 1200, `${s(r.w.blank)} s`);
  check(`${mix}: one request for each batch of posts, no more`, r.s.asked <= r.s.items / 12, `${r.s.asked} for ${r.s.items} posts`);
  if (process.env.TRACE) console.log(r.log.map((x) => x.join(' ')).join('\n'));
  await ctx.close();
}
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
