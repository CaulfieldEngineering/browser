// Instagram's own Recent searches on a 24-hour clock (ig-tidy.js pinRecent; Joe, 2026-12-18: "Can you pin them and run
// this on a 24 hour basis", "Just something so they don't stay forever but I can't just search a bunch of junk and hide
// them", "I don't need a mark"). On a fake clock: a flagged row stays on top under 30 later searches for 24 hours, then
// leaves at 24 hours by its own X; a clean row leaves at 24 hours; nothing leaves before; a row's time comes from the feed
// when the feed has it, else from first seen; an X that does nothing gets the row hidden; the user's own Clear all and X
// still do nothing; a list with nothing flagged is left exactly as Instagram drew it. Made-up names; the one flagged
// handle comes from the shared rules' own tests and is never printed.
//   node filter/test/ig-recent-pin.test.mjs        (ENGINE=webkit for WebKit)
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const pw = require('playwright');
const engine = pw[process.env.ENGINE || 'chromium'];
let failed = 0; const check = (n, ok, x = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} ${ok ? '' : x}`); if (!ok) failed++; };

const FLAG = ['fem', 'dom', 'queen'].join(''); // a handle the shared rules flag (named-words.test.mjs); never printed
const HOUR = 3600e3, MIN = 60e3, DAY = 24 * HOUR;
const T0 = Date.parse('2026-12-18T01:00:00-05:00');

// Instagram's search panel, shaped like its markup: the box, the "Recent" heading with Clear all, the list of rows, each
// a link (picture, handle, name) and an X that removes the row (Instagram's own remove). `stubborn` rows' X does nothing.
const PAGE = `<html><head><style>body{margin:0;font:14px sans-serif} .r{display:flex;align-items:center;height:44px} #list{width:360px}</style></head><body>
<div role="dialog"><div><input aria-label="Search input" placeholder="Search" value=""></div>
<div id="results"></div>
<div><div class="head"><span>Recent</span><div role="button" tabindex="0" id="clearall">Clear all</div></div>
<div id="list"></div></div></div>
<script>
  const X = () => '<div role="button" tabindex="0" class="xrow"><svg aria-label="Close" width="16" height="16"><title>Close</title></svg></div>';
  window.rowHtml = (h, stubborn) => '<div class="r" data-h="' + h + '"' + (stubborn ? ' data-stubborn="1"' : '') + '><a href="/' + h + '/" role="link"><img src="data:," width="44" height="44"><span>' + h + '</span></a>' + X() + '</div>';
  window.addRow = (h, stubborn) => { document.getElementById('list').insertAdjacentHTML('afterbegin', rowHtml(h, stubborn)); };
  // Instagram's own handler on each X (bubble phase, on the element): removes its row unless stubborn.
  document.addEventListener('click', (e) => { const x = e.target.closest && e.target.closest('.xrow'); if (!x) return; const r = x.closest('.r'); if (r && !r.dataset.stubborn) r.remove(); });
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#clearall')) document.getElementById('list').innerHTML = ''; });
  // A search: words in the box, a result opened, the box cleared, the account first in Recent.
  window.search = (words, h) => {
    const box = document.querySelector('input'); box.value = words;
    const res = document.getElementById('results'); res.innerHTML = '<a href="/' + h + '/" id="res"><span>' + h + '</span></a>';
    const a = document.getElementById('res'); a.addEventListener('click', (e) => e.preventDefault()); a.click();
    res.innerHTML = ''; box.value = ''; addRow(h);
  };
</script></body></html>`;

const browser = await engine.launch();
const ctx = await browser.newContext({ viewport: { width: 420, height: 2400 } });
await ctx.clock.install({ time: T0 }); // before the filter's scripts, so their timers are on the fake clock
const FEED = [{ query: '@feedonly', at: new Date(T0 + 2 * HOUR).toISOString(), matched: true }, { query: 'some plain words', at: new Date(T0).toISOString(), matched: false }];
await ctx.route('https://www.instagram.com/**', (r) => r.fulfill({ contentType: 'text/html', body: PAGE }));
await ctx.addInitScript({ content: `globalThis.__feedAsks = 0; globalThis.webkit = { messageHandlers: { igf: { postMessage: (m) => { if (m.op === 'recentFeed') { globalThis.__feedAsks++; return Promise.resolve({ ok: true, searches: ${JSON.stringify(FEED)} }); } return Promise.resolve(true); } } } };` });
for (const f of ['filter-config.js', 'rules.js', 'ig-core.js', 'ig-tidy.js']) await ctx.addInitScript({ content: fs.readFileSync(path.join(shared, f), 'utf8') });
const page = await ctx.newPage();
await page.goto('https://www.instagram.com/explore/search/');
// Rows already in Recent before the filter ever saw them: a clean one, one the feed marks, one whose X does nothing.
await page.evaluate(() => { addRow('stubborn_one', true); addRow('feedonly'); addRow('old_plain'); });
await page.clock.runFor(2500);

const state = () => page.evaluate(() => {
  const rows = [...document.querySelectorAll('#list > .r')].filter((r) => getComputedStyle(r).display !== 'none');
  rows.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  return { order: rows.map((r) => r.dataset.h), all: [...document.querySelectorAll('#list > .r')].map((r) => r.dataset.h), hidden: [...document.querySelectorAll('#list > .r')].filter((r) => getComputedStyle(r).display === 'none').map((r) => r.dataset.h), pinlist: document.getElementById('list').hasAttribute('data-igx-pinlist'), ordered: document.querySelectorAll('[data-igx-order]').length };
});
const anon = (s) => JSON.stringify(s).split(FLAG).join('<flagged>');

let s = await state();
check('before anything is flagged the list is exactly as Instagram drew it', !s.pinlist && s.ordered === 0 && s.order.join() === 'old_plain,feedonly,stubborn_one', anon(s));

// The flagged search, then a clean one, then 30 junk searches over the next 20 hours.
await page.evaluate((h) => search('some words', h), FLAG);
await page.clock.runFor(1500);
await page.clock.fastForward(MIN);
await page.evaluate(() => search('a clean search', 'clean_account'));
await page.clock.runFor(1500);
let pinnedAll = true, worst = null;
for (let i = 0; i < 30; i++) {
  await page.clock.fastForward(40 * MIN);
  await page.evaluate((i) => search('junk ' + i, 'junk_' + i), i);
  await page.clock.runFor(1500);
  s = await state();
  // newest flagged first: once its time has come, the feed's row (searched at T0+2h) above the flagged search (T0)
  const t = await page.evaluate(() => Date.now());
  const ok = (t > T0 + 2 * HOUR + MIN ? s.order[0] === 'feedonly' && s.order[1] === FLAG : s.order[0] === FLAG) && s.all.includes('clean_account');
  if (!ok) { pinnedAll = false; worst = worst || s; }
}
check('a flagged row stays pinned on top under 30 later searches (newest flagged first)', pinnedAll, anon(worst));
s = await state();
check('later searches sit below the pinned rows, newest first, as Instagram put them', s.order[2] === 'junk_29' && s.order[3] === 'junk_28', anon(s));

// Just before 24 hours: nothing has left.
const now = await page.evaluate(() => Date.now());
await page.clock.fastForward(T0 + DAY - 2 * MIN - now);
await page.clock.runFor(6000);
s = await state();
check('before 24 hours nothing has left the list', [FLAG, 'clean_account', 'old_plain', 'stubborn_one', 'feedonly'].every((h) => s.order.includes(h)), anon(s));
check('before 24 hours the flagged row is still pinned', s.order[1] === FLAG, anon(s));

// The user's own Clear all and X do nothing.
await page.evaluate(() => { document.getElementById('clearall').click(); document.querySelector('.r[data-h="junk_3"] .xrow').click(); });
await page.clock.runFor(1500);
s = await state();
check('Clear all and a row\'s X pressed by hand remove nothing', s.all.length === 35 && s.all.includes('junk_3'), anon(s));

// 24 hours on: the flagged search, the clean one and the rows first seen at load leave; the feed's row (searched at
// T0+2h) and the junk stay.
await page.clock.fastForward(4 * MIN);
await page.clock.runFor(16000);
s = await state();
check('at 24 hours the flagged row leaves the list by its own X', !s.all.includes(FLAG), anon(s));
check('at 24 hours a clean row leaves the list', !s.all.includes('clean_account') && !s.all.includes('old_plain'), anon(s));
check('a row whose X does nothing is hidden from the list after three presses', s.hidden.includes('stubborn_one') && !s.order.includes('stubborn_one'), anon(s));
check('a row the feed dates later (searched at +2h) is not taken at first-seen + 24 h, and stays pinned', s.order[0] === 'feedonly', anon(s));
check('the 30 later searches are all still there', s.all.filter((h) => /^junk_/.test(h)).length === 30, anon(s));

await page.clock.fastForward(2 * HOUR + MIN);
await page.clock.runFor(16000);
s = await state();
check('the feed\'s row leaves at its own 24 hours', !s.all.includes('feedonly'), anon(s));
check('with nothing flagged left, the list is exactly as Instagram drew it (no order, no flex)', !s.pinlist && s.ordered === 0 && (await page.evaluate(() => document.getElementById('list').getAttribute('style'))) === null, anon(s));
check('first junk search leaves at its own 24 hours, the latest stays', !s.all.includes('junk_0') && s.all.includes('junk_29'), anon(s));
check('the feed was asked, not every pass (at most every 30 s)', await page.evaluate(() => globalThis.__feedAsks > 0 && globalThis.__feedAsks < 6000), String(await page.evaluate(() => globalThis.__feedAsks)));
await browser.close();
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);
