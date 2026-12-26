// Scrolling the Following feed never throws it back up and never loads it again: a long way down without resting, with
// short moves back up, through posts seen before (rows), hidden posts (folded) and ordinary ones.
//   ENGINE=webkit node filter/test/ig-scroll.test.mjs
// What went wrong (2026-12-26): a hidden post put back above the screen is laid out at full height for a moment and then
// folded. The browser's own scroll anchoring (WebKit 27) answered the fold and not the moment before it, so the page moved
// up by that post, which put back the next ones, and so on. The numbers lines of such a visit are leaps with nothing moved.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PATTERNS, feed, bridge } from './ig-feed-page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared'), own = path.join(here, '..', '..', 'ios', 'Instagram');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const engine = process.env.ENGINE || 'webkit';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); if (!ok) failed++; };
const browser = await require('playwright')[engine].launch();

// Each frame against the one before: a shown post in sight in both that went down the screen by more than the hand moved
// it (thrown), or no post in both and an earlier one now on top (thrown by more than a screen).
const watch = `globalThis.__thrown = []; (() => { let was = null; const look = () => { const now = new Map();
  for (const a of document.querySelectorAll('article.plain')) { const r = a.getBoundingClientRect(); if (r.bottom > 44 && r.top < innerHeight) now.set(+a.dataset.i, r.top); }
  if (was && was.size && now.size) { const both = [...now.keys()].find((i) => was.has(i));
    if (both === undefined ? Math.min(...now.keys()) < Math.min(...was.keys()) : now.get(both) - was.get(both) > 250) __thrown.push([both === undefined ? -1 : both, both === undefined ? 0 : Math.round(now.get(both) - was.get(both)), Math.round(scrollY)]); }
  was = now; requestAnimationFrame(look); }; requestAnimationFrame(look); })();`;

async function run(name, { pattern, seen, judge }) {
  const total = 120, ctx = await browser.newContext({ viewport: { width: 390, height: 763 } });
  let loads = 0;
  await ctx.route('https://www.instagram.com/**', (r) => { loads++; r.fulfill({ contentType: 'text/html; charset=utf-8', body: feed({ pattern, total, wait: 300 }) }); });
  await ctx.route(/cdninstagram\.com/, (r) => r.fulfill({ contentType: 'image/png', body: png }).catch(() => {}));
  await ctx.addInitScript(`if (!localStorage.getItem('igapp.seen.v1')) localStorage.setItem('igapp.seen.v1', JSON.stringify(Object.fromEntries([...Array(${seen}).keys()].filter((i) => i % 3 && !(${PATTERNS[pattern]})(i)).map((i) => ['VFEED' + i + 'x', Date.now() - 864e5]))));`);
  const add = (dir, f) => ctx.addInitScript({ content: fs.readFileSync(path.join(dir, f), 'utf8') });
  await add(own, 'ig-app-page.js');
  await ctx.addInitScript({ content: bridge.replace("diag(k, n) {", "diag(k, n) { if (k === 'jump') (globalThis.__jumps = globalThis.__jumps || []).push(n);").replace(', 40))', `, ${judge}))`) });
  await add(own, 'ig-app.js'); await add(own, 'ig-fold.js');
  for (const f of ['filter-config.js', 'rules.js', 'ig-core.js', 'ig-filter.js', 'ig-tidy.js', 'hide-rules.js']) await add(shared, f);
  await ctx.addInitScript(watch);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check(`${name}: no page error`, false, String(e)));
  await page.goto('https://www.instagram.com/?variant=following');
  await page.waitForSelector('[data-igx-fold]', { state: 'attached' }); await page.waitForSelector('[data-igapp-row]', { state: 'attached' });
  await page.waitForTimeout(800); await page.mouse.move(200, 500);
  const touch = (t) => page.evaluate((t) => { dispatchEvent(Object.assign(new Event(t), { touches: t === 'touchstart' ? [{ clientY: 500 }] : [] })); }, t);
  for (let k = 0; k < 40; k++) {
    const way = k % 7 > 4 ? -1 : 1; // five swipes down, two up
    await touch('touchstart'); for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, 45 * way); await page.waitForTimeout(12); }
    await touch('touchend'); for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 30 * way); await page.waitForTimeout(14); } // rolling on
    await page.waitForTimeout(k % 3 === 2 ? 700 : 90);
  }
  await page.waitForTimeout(600);
  const r = await page.evaluate(() => ({ thrown: __thrown, leaps: (globalThis.__jumps || []).filter((j) => j.k === 2 && !j.d && j.dy < -700 && j.act >= 0 && j.act < 60).length,
    rows: document.querySelectorAll('[data-igapp-row], [data-igx-fold]').length, end: feedState().end, asked }));
  check(`${name}: never thrown back up`, r.thrown.length === 0, `${r.thrown.length} times ${JSON.stringify(r.thrown.slice(0, 5))}`);
  check(`${name}: no leap beside a hide, as the phone logged them`, r.leaps === 0, `${r.leaps}`);
  check(`${name}: the page is loaded once`, loads === 1, `${loads}`);
  check(`${name}: it got a long way down, still folding`, r.end > 60 && r.rows > 0, JSON.stringify([r.end, r.rows, r.asked]));
  await ctx.close();
}
await Promise.all([
  run('half hidden, 60 seen', { pattern: 'half', seen: 60, judge: 40 }),
  run('runs of 5 hidden, 40 seen', { pattern: 'run5', seen: 40, judge: 40 }),
  run('runs of 5 hidden, a slow judge', { pattern: 'run5', seen: 80, judge: 600 }),
]);
await browser.close();
console.log(failed ? `${failed} failed` : `${engine}: all passed`);
process.exit(failed ? 1 : 0);
