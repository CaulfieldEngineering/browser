// Instagram's own Recent searches cannot be cleared (ig-tidy.js lockRecent; Joe, 2026-12-17: "oh locking instagram's
// clear all."): "Clear all" and each recent row's X are invisible and inert, the rest of the page untouched, on the
// search panel and on Your activity's recent searches. Fixtures shaped like Instagram's markup, made-up names.
//   node filter/test/ig-recent-lock.test.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const { chromium } = require('playwright');
let failed = 0; const check = (n, ok, x = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} ${ok ? '' : x}`); if (!ok) failed++; };

const X = (label) => `<div role="button" tabindex="0" class="xrow"><svg aria-label="${label}" width="16" height="16"><title>${label}</title></svg></div>`;
const row = (i) => `<div class="r"><a href="/someone${i}/" role="link"><img src="data:," width="44" height="44"><span>someone${i}</span></a>${X('Close')}</div>`;
const PANEL = `<html><body><div role="dialog"><div><input aria-label="Search input" placeholder="Search" value=""><div role="button" aria-label="Clear the search box"><svg aria-label="Clear the search box"></svg></div></div>
  <div><div class="head"><span>Recent</span><div role="button" tabindex="0" id="clearall">Clear all</div></div>${row(1)}${row(2)}</div></div>
  <div id="elsewhere"><div role="button" tabindex="0" id="otherclose"><svg aria-label="Close"></svg></div><button id="follow">Follow</button></div></body></html>`;
const ACTIVITY = `<html><body><h1>Recent searches</h1><button id="clearall2">Clear all</button>${row(3)}</body></html>`;

const browser = await chromium.launch();
const ctx = await browser.newContext();
await ctx.route('https://www.instagram.com/**', (r) => r.fulfill({ contentType: 'text/html', body: /recent_searches/.test(r.request().url()) ? ACTIVITY : PANEL }));
await ctx.addInitScript({ content: `globalThis.__sent = []; globalThis.webkit = { messageHandlers: { igf: { postMessage: (m) => { globalThis.__sent.push(m); return Promise.resolve(true); } } } };` });
for (const f of ['filter-config.js', 'rules.js', 'ig-core.js', 'ig-tidy.js', 'typed.js']) await ctx.addInitScript({ content: fs.readFileSync(path.join(shared, f), 'utf8') });
await ctx.addInitScript({ content: `addEventListener('click', (e) => { (globalThis.__clicked = globalThis.__clicked || []).push(e.target.closest('[id]') ? e.target.closest('[id]').id : (e.target.closest('.xrow') ? 'rowx' : '')); });` });
const page = await ctx.newPage();
await page.goto('https://www.instagram.com/explore/search/');
await page.waitForTimeout(1200);
const st = await page.evaluate(() => {
  const vis = (el) => el && getComputedStyle(el).visibility !== 'hidden';
  return { clearall: vis(document.getElementById('clearall')), rowX: [...document.querySelectorAll('.r .xrow')].map(vis), searchBoxX: vis(document.querySelector('[aria-label="Clear the search box"]')), other: vis(document.getElementById('otherclose')), follow: vis(document.getElementById('follow')), rows: [...document.querySelectorAll('.r a')].every(vis) };
});
check('"Clear all" is hidden in place', st.clearall === false, JSON.stringify(st));
check('each recent row\'s X is hidden in place', st.rowX.length === 2 && st.rowX.every((v) => v === false), JSON.stringify(st));
check('the rows themselves still show and open', st.rows);
check('the search box\'s own clear, a close elsewhere and Follow are untouched', st.searchBoxX && st.other && st.follow, JSON.stringify(st));
await page.evaluate(() => { globalThis.__clicked = []; document.getElementById('clearall').click(); document.querySelector('.r .xrow').click(); document.getElementById('clearall').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
check('a click on them reaches nothing', (await page.evaluate(() => globalThis.__clicked)).length === 0, JSON.stringify(await page.evaluate(() => globalThis.__clicked)));
// Instagram's own search box: every search is sent when a result is opened, plain words as an ordinary row.
await page.evaluate(() => { globalThis.__sent = []; const i = document.querySelector('input[placeholder="Search"]'); i.value = 'made up account'; document.querySelector('.r a').addEventListener('click', (e) => e.preventDefault()); document.querySelector('.r a').click(); });
const sent = await page.evaluate(() => globalThis.__sent.filter((m) => m.op === 'typed'));
check('a search in Instagram\'s own box is sent when a result is opened, as an ordinary row', sent.length === 1 && sent[0].text === 'made up account' && sent[0].plain === true, JSON.stringify(sent));
await page.goto('https://www.instagram.com/your_activity/recent_searches/');
await page.waitForTimeout(1200);
const st2 = await page.evaluate(() => ({ clearall: getComputedStyle(document.getElementById('clearall2')).visibility, x: getComputedStyle(document.querySelector('.r .xrow')).visibility }));
check('Your activity\'s recent searches: Clear all and the X are hidden too', st2.clearall === 'hidden' && st2.x === 'hidden', JSON.stringify(st2));
await browser.close();
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
