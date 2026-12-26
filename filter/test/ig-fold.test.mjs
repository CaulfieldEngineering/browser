// A run of hidden posts on the Following feed takes almost no room, and the feed never stops loading for it.
//   ENGINE=webkit node filter/test/ig-fold.test.mjs [only this case]
// The page's list is Instagram's own, ported from its page code as served (PolarisIGVirtualList, PolarisGenericVirtualFeed,
// PolarisSizeCache): only the posts near the screen are in the page, a post's size is learnt when the list draws, and the
// next 12 posts are asked for only on a scroll of the window (or when the number of posts changes) with one screen or less
// left (ten or less at low priority), at most every 250 ms. A post's own markup is that of Instagram's feed post
// (PolarisFeedCard, PolarisPostHeader.next, PolarisPostTimestamp): no <header> element; the picture, name and options in
// plain boxes; the time in a link under the caption on a phone; on a tall video the top strip lies over the picture. The filter's own scripts hide the flagged posts.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', 'shared'), own = path.join(here, '..', '..', 'ios', 'Instagram');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const engine = process.env.ENGINE || 'webkit';
const pw = require('playwright')[engine];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const CDN = 'https://scontent-iad3-1.cdninstagram.com/v/t51.2885-15';

const PATTERNS = {
  none: '() => false', half: '(i) => i % 2 === 1', most: '(i) => i % 10 !== 4', all: '() => true',
  run5: '(i) => i % 9 >= 4', run20: '(i) => i % 24 >= 4', run50: '(i) => i % 54 >= 4', top20: '(i) => i < 20',
};
const feed = ({ pattern, total, wait, loads = 1e9, noList = false }) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>html,body{margin:0}main{display:block}.root{display:flex;flex-direction:column;height:100%}.top{height:40px;box-sizing:border-box;padding:4px 16px;display:flex;align-items:center}.strip{display:flex;align-items:center;width:100%}.ava{margin-right:12px}.ava img{display:block;border-radius:50%}.who{flex-grow:1}.media{position:relative}.over{position:absolute;top:0;left:0;width:100%;z-index:1;padding:12px;box-sizing:border-box}.over a{color:#fff}.when{height:18px}</style></head><body>
<header style="position:sticky;top:0;height:44px;background:#fff;z-index:2">Following</header><div style="height:100px">stories</div><main role="main"><div id="vroot"><div id="vlist"></div></div><div id="spin" style="height:48px">Loading</div></main>
<div id="other" style="display:none;height:900px">a post</div>
<script>
  const TOTAL = ${total}, EST = 800, OVER = 3, bad = ${PATTERNS[pattern]};
  let items = 12, fetching = false; window.asked = 0;
  const sizes = new Map(), getSize = (i) => sizes.has(i) ? sizes.get(i) : EST;
  const dist = (a, b) => { let e = 0; for (let r = a; r < b; r++) e += getSize(r); return e; };
  const getIndex = (t, n) => { let e = 0; for (let r = 0; r < n; r++) if ((e += getSize(r)) > t) return r; return n; };
  const getLastIndex = (t, n) => { let e = 0; for (let r = 0; r < n; r++) if ((e += getSize(r)) > t) { if (r + 1 < n && getSize(r + 1) === 0) continue; return r; } return n; };
  const zeros = (a, b) => { let e = 0; for (let r = a; r < b; r++) if (getSize(r) === 0) e++; return e; };
  const root = document.getElementById('vroot'), list = document.getElementById('vlist'), kids = new Map();
  const list$ = { props: { get itemCount() { return items; }, renderer() {} }, state: { renderStart: 0, renderEnd: 2, visibleStart: 0, visibleEnd: 0 }, forceUpdate() { render(); },
    componentDidUpdate(was) { if (was.itemCount !== items) look().then((s) => { if (s <= 1) next(s); }); } };
  const feed$ = { props: { get hasNextPage() { return items < TOTAL; }, get isFetching() { return fetching; } } };
  const make = (i) => { const w = document.createElement('div'), a = document.createElement('article'); w.appendChild(a); a.dataset.i = i; const k = bad(i) ? 'flag' : 'plain'; a.className = k;
    ${noList ? '' : `a.__reactFiber$test = { stateNode: a, return: { stateNode: null, return: { stateNode: list$, return: { stateNode: feed$, return: null } } } };`}
    const strip = '<div class="strip"><div class="ava"><div role="button"><img alt="acct' + i + '&apos;s profile picture" src="${CDN}/plain-ava' + i + '.jpg" width="32" height="32"></div></div><div class="who"><div><a role="link" href="/acct' + i + '/">acct' + i + '</a></div></div><div><div class="more" role="button"><svg aria-label="More options" width="24" height="24"></svg></div></div></div>', over = i % 5 === 3;
    a.innerHTML = '<div class="root">' + (over ? '' : '<div class="top">' + strip + '</div>') + '<div class="media">' + (over ? '<div class="over">' + strip + '</div>' : '') + '<img class="pic" src="${CDN}/' + k + '-vf' + i + '.jpg" style="width:390px;height:' + (420 + (i % 4) * 40 + (over ? 40 : 0)) + 'px;display:block"></div><div class="details"><div style="height:30px"><a href="/acct' + i + '/">acct' + i + '</a> post ' + i + '</div><div class="when"><a href="/acct' + i + '/p/VFEED' + i + 'x/"><span><time datetime="' + new Date(Date.now() - 3 * 3600e3).toISOString() + '">3 hours ago</time></span></a></div></div></div>'; return w; };
  const measures = []; let framed = false;
  const flush = () => { framed = false; let f; while ((f = measures.shift())) f(); };
  const measure = (f) => { measures.push(f); if (!framed) { framed = true; requestAnimationFrame(flush); } };
  let away = false; // the feed is gone from the page (a post is open): its list is too, and draws nothing
  function render() {
    if (away) return;
    const s = list$.state, end = Math.min(s.renderEnd, items);
    for (const [i, el] of kids) if (i < s.renderStart || i >= end) { el.remove(); kids.delete(i); }
    for (let i = s.renderStart; i < end; i++) if (!kids.has(i)) { const next = [...kids.keys()].filter((k) => k > i).sort((a, b) => a - b)[0]; const el = make(i); list.insertBefore(el, next === undefined ? null : kids.get(next)); kids.set(i, el); }
    list.style.cssText = 'display:flex;flex-direction:column;position:relative;padding-top:' + dist(0, s.renderStart) + 'px;padding-bottom:' + dist(s.renderEnd, items) + 'px';
    document.getElementById('spin').textContent = items < TOTAL || fetching ? 'Loading' : "You're all caught up";
    measure(() => { for (let l = 0; l < list.children.length; l++) { const c = list.children[l], e = c.getBoundingClientRect(), n = c.nextElementSibling;
      const u = e.height === 0 ? 0 : n ? n.getBoundingClientRect().top - e.top : list.getBoundingClientRect().bottom - parseFloat(list.style.paddingBottom) - e.top; if (getSize(s.renderStart + l) !== u) sizes.set(s.renderStart + l, u); } });
  }
  const look = () => new Promise((ok) => measure(() => { const start = Math.max(0, -root.getBoundingClientRect().top), size = innerHeight, all = root.scrollHeight;
    Promise.resolve().then(() => { if (away) return; const l = getIndex(start, items), s = getLastIndex(start + size, items) + 1, o = list$.state;
      const ns = { renderEnd: s + OVER + zeros(s, items), renderStart: Math.max(0, l - OVER - zeros(0, l)), visibleEnd: s, visibleStart: l };
      if (['renderEnd', 'renderStart', 'visibleEnd', 'visibleStart'].some((k) => ns[k] !== o[k])) { list$.state = ns; render(); }
      ok((all - start) / size - 1); }); }));
  let last = 0, late = 0;
  const next = (screens) => { const go = () => { late = 0; last = Date.now(); if (items < TOTAL && !fetching && next.at <= 10) { fetching = true; window.asked++; setTimeout(() => { fetching = false; const had = items; if (window.asked <= ${loads}) items = Math.min(TOTAL, items + 12); render(); look().then((s) => { if (items !== had && s <= 1) next(s); }); }, ${wait}); render(); } };
    next.at = screens; if (!late) late = setTimeout(go, Math.max(0, 250 - (Date.now() - last))); };
  addEventListener('scroll', () => { if (!away) look().then(next); }, { capture: true, passive: true });
  // a post opened over the feed's place and Back, as Instagram does it: the feed goes and is drawn again from the sizes kept
  let kept = 0;
  window.openPost = () => { kept = scrollY; away = true; for (const [i, el] of kids) { el.remove(); kids.delete(i); } root.style.display = 'none'; document.getElementById('other').style.display = 'block'; history.pushState({}, '', '/p/ABCDE1/'); scrollTo(0, 0); };
  addEventListener('popstate', () => { away = false; root.style.display = ''; document.getElementById('other').style.display = 'none'; render(); scrollTo(0, kept); });
  window.feedState = () => ({ items, fetching, asked: window.asked, start: list$.state.renderStart, end: list$.state.renderEnd });
  render(); requestAnimationFrame(look);
</script></body></html>`;

const bridge = `globalThis.IGFilterBridge = { stat() {}, diag(k, n) { if (k === 'rows') globalThis.__told = n; }, report() {}, byHand: async () => [], seenOn: async () => localStorage.getItem('test-off') !== '1',
  classifyUrl: (u) => new Promise((r) => setTimeout(() => r(/flag/.test(u) ? { Sexy: 0.8, Neutral: 0.2, Porn: 0, Hentai: 0, Drawing: 0, Revealing: 0.1 } : { Neutral: 0.97, Sexy: 0.01, Porn: 0, Hentai: 0, Drawing: 0.02, Revealing: 0.02 }), 40)),
  classifyData: async () => ({ Neutral: 0.99, Sexy: 0, Porn: 0, Hentai: 0, Drawing: 0, Revealing: 0.01 }) };`;

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); if (!ok) failed++; };
const browser = await pw.launch();
const read = (page) => page.evaluate(() => {
  const H = innerHeight, out = { y: scrollY, shown: [], shownPx: 0, seen: [], tops: {}, wheel: !!document.getElementById('igapp-wait') || (feedState().items < TOTAL && document.getElementById('spin').getBoundingClientRect().top < H), ...feedState() };
  for (const a of document.querySelectorAll('article')) {
    const r = a.getBoundingClientRect(), on = r.bottom > 44 && r.top < H;
    if (a.className === 'flag') { // nothing of a flagged post may be seen once it is in the page and judged
      const img = a.querySelector('.pic'), cs = getComputedStyle(img);
      if (on && r.height > 1 && cs.visibility !== 'hidden' && !document.querySelector('html[data-none]') && a.hasAttribute('data-igx') && cs.opacity !== '0' && getComputedStyle(a).visibility !== 'hidden') out.seen.push(+a.dataset.i);
      continue;
    }
    out.tops[a.dataset.i] = r.top;
    if (on) { out.shown.push(+a.dataset.i); out.shownPx += Math.min(H, r.bottom) - Math.max(0, r.top); }
  }
  return out;
});
async function open(o) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let loads = 0;
  await ctx.route('https://www.instagram.com/**', (r) => { loads++; r.fulfill({ contentType: 'text/html; charset=utf-8', body: feed(o) }); });
  await ctx.route(/cdninstagram\.com/, (r) => r.fulfill({ contentType: 'image/png', body: png }).catch(() => {}));
  const add = (dir, f) => ctx.addInitScript({ content: fs.readFileSync(path.join(dir, f), 'utf8') });
  // A hidden post is never noted as seen, so none is among them (but where a test asks for it: seenAll).
  if (o.seen) await ctx.addInitScript(`if (!localStorage.getItem('test-seeded')) { localStorage.setItem('test-seeded', '1'); localStorage.setItem('igapp.seen.v1', JSON.stringify(Object.fromEntries([...Array(${o.seen}).keys()].filter((i) => ${!!o.seenAll} || !(${PATTERNS[o.pattern]})(i)).map((i) => ['VFEED' + i + 'x', Date.now() - 864e5])))); }`);
  await add(own, 'ig-app-page.js');
  await ctx.addInitScript({ content: bridge });
  await add(own, 'ig-app.js'); await add(own, 'ig-fold.js');
  for (const f of ['filter-config.js', 'rules.js', 'ig-core.js', 'ig-filter.js', 'ig-tidy.js', 'hide-rules.js']) await add(shared, f);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check('no page error', false, String(e)));
  await page.goto('https://www.instagram.com/?variant=following');
  return { page, ctx, loads: () => loads };
}
/** Waits until `f(state)`; gives the last state. */
async function until(page, f, ms = 15000) { const t = Date.now(); let s; do { s = await read(page); if (f(s)) return s; await page.waitForTimeout(80); } while (Date.now() - t < ms); return s; }
/** The page has stopped: two reads apart are the same. */
async function rest(page) {
  await page.evaluate(() => new Promise((ok) => { const t0 = Date.now(); let was = '', since = t0;
    const look = () => { const now = [scrollY, JSON.stringify(feedState()), ...[...document.querySelectorAll('article')].map((a) => a.dataset.i + ':' + Math.round(a.getBoundingClientRect().top))].join(' ');
      if (now !== was) { was = now; since = Date.now(); }
      if (Date.now() - since > 260 && !feedState().fetching && !document.getElementById('igapp-wait') || Date.now() - t0 > 9000) ok(); else setTimeout(look, 40); }; look(); }));
  return read(page);
}
const wants = (pattern, total) => { const bad = eval(PATTERNS[pattern]); return [...Array(total).keys()].filter((i) => !bad(i)); };

const only = process.argv[2], trace = process.env.TRACE;
const cases = [];
for (const pattern of Object.keys(PATTERNS)) for (const wait of [120, 2500]) cases.push({ pattern, wait, total: /^(none|half|all)$/.test(pattern) ? 48 : 120 });
cases.push({ pattern: 'none', wait: 120, total: 240, seen: 200 }, { pattern: 'half', wait: 120, total: 140, seen: 100 }, { pattern: 'none', wait: 2500, total: 80, seen: 60 });
for (const c of cases) {
  const name = `${c.pattern}${c.wait > 1000 ? ', slow network' : ''}${c.seen ? `, ${c.seen} seen at the top` : ''}`;
  if (only && name !== only) continue;
  const { page, ctx, loads } = await open(c);
  const good = wants(c.pattern, c.total), got = new Set();
  // The first screen fills by itself.
  if (good.length) {
    const s = await until(page, (s) => s.shownPx > 500, 40000);
    check(`${name}: the first screen has posts on it without a touch`, s.shownPx > 500, JSON.stringify({ px: s.shownPx, items: s.items, y: s.y }));
  }
  if (c.pattern !== 'none') await page.waitForSelector('[data-igx-fold]', { state: 'attached' }); // the first pictures are judged
  // Down to the end, a swipe at a time, resting; every shown post is met, and the feed gets to its end.
  let seen = 0, jumps = [], empty = 0, steps = 0;
  await page.mouse.move(200, 500);
  for (; steps < 260; steps++) {
    const a = await rest(page);
    a.shown.forEach((i) => got.add(i)); seen += a.seen.length;
    if (a.shownPx < 250 && a.items < c.total && !a.wheel) empty++; // Instagram's own loading row in sight counts as loading
    const end = await page.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2);
    if (end && a.items >= c.total && a.end >= a.items) break;
    await page.mouse.wheel(0, 560);
    await page.waitForFunction((y) => scrollY !== y, a.y, { timeout: 700 }).catch(() => {});
    const b = await rest(page); if (trace) console.log(steps, a.y, b.y, b.items, b.start, b.end, Math.round(b.shownPx), Date.now() % 1e6);
    // a post in sight before and after moves up by the swipe, never the other way
    for (const i of a.shown) if (b.tops[i] !== undefined) { const d = a.tops[i] - b.tops[i]; if (d < -2 || d > 564) jumps.push([i, Math.round(d)]); }
  }
  const end = await rest(page);
  check(`${name}: scrolling down reaches the end of the feed`, end.items === c.total && steps < 260, `items ${end.items} of ${c.total}, ${steps} swipes`);
  check(`${name}: every shown post is met on the way`, good.every((i) => got.has(i)), `missing ${good.filter((i) => !got.has(i)).slice(0, 8)}`);
  check(`${name}: no hidden post is seen`, seen === 0);
  check(`${name}: no jumps going down`, jumps.length === 0, JSON.stringify(jumps.slice(0, 6)));
  check(`${name}: no resting screen is left empty while there is more`, empty === 0, `${empty} of ${steps}`);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const room = good.reduce((s, i) => s + 420 + (i % 4) * 40 + 100, 0) + 400 + 844;
  if (!c.seen) check(`${name}: the hidden posts take almost no room`, height < room, `${height} against ${room}`);
  // Back up to the top.
  jumps = []; let up = 0; const back = new Set();
  for (; up < 260; up++) {
    const a = await rest(page); a.shown.forEach((i) => back.add(i)); seen += a.seen.length;
    if (a.y <= 0) break;
    await page.mouse.wheel(0, -560);
    await page.waitForFunction((y) => scrollY !== y, a.y, { timeout: 700 }).catch(() => {});
    const b = await rest(page);
    for (const i of a.shown) if (b.tops[i] !== undefined) { const d = b.tops[i] - a.tops[i]; if (d < -2 || d > 564) jumps.push([i, Math.round(d)]); }
  }
  check(`${name}: back up to the top without a jump, every shown post there`, up < 260 && jumps.length === 0 && good.every((i) => back.has(i)) && seen === 0, `${up} swipes, jumps ${JSON.stringify(jumps.slice(0, 6))}, missing ${good.filter((i) => !back.has(i)).slice(0, 6)}`);
  // Back from a post: the same place.
  if (good.length > 3) {
    for (let n = 0; n < 5; n++) { await page.mouse.wheel(0, 560); await rest(page); }
    const a = await rest(page);
    await page.evaluate(() => openPost()); await page.waitForTimeout(500);
    const w = await page.evaluate(() => !!document.getElementById('igapp-wait'));
    await page.goBack(); const b = await until(page, (s) => a.shown.some((i) => Math.abs((s.tops[i] ?? 1e9) - a.tops[i]) <= 2), 5000); const d = await rest(page);
    check(`${name}: Back from a post is the same place`, a.shown.some((i) => Math.abs((d.tops[i] ?? 1e9) - a.tops[i]) <= 2) && !w, JSON.stringify([a.shown, d.shown, a.y, d.y, b.y, a.tops, d.tops, a.start, d.start, a.items, d.items]));
  }
  // The fresh return (what the app does after ten minutes): the feed again, at the top, filling by itself.
  await page.goto('https://www.instagram.com/?variant=following');
  const f = good.length ? await until(page, (s) => s.shownPx > 500, 40000) : await rest(page);
  check(`${name}: a fresh feed fills again, at the top`, loads() === 2 && f.y < 60 && (!good.length || f.shownPx > 500), JSON.stringify({ y: f.y, px: f.shownPx }));
  await ctx.close();
}
// Nobody touching: however the network does and whatever is hidden, a hard ceiling on what Instagram is asked for.
for (const [name, o] of [['every post hidden', { pattern: 'all' }], ['nine in ten hidden', { pattern: 'most' }], ['one load, then every load fails', { pattern: 'all', loads: 1 }], ['every load fails', { pattern: 'most', loads: 0 }], ['nothing hidden', { pattern: 'none' }], ['every post seen before', { pattern: 'none', seen: 600 }], ['every post seen before, every load fails', { pattern: 'none', seen: 600, loads: 0 }]]) {
  if (only && only !== 'limit') continue;
  const { page, ctx } = await open({ total: 600, wait: 120, ...o });
  await page.waitForTimeout(30000);
  const a = (await read(page)).asked, most = o.loads === undefined ? 8 : 4;
  check(`30 seconds untouched, ${name}: ${most} requests at most`, a <= most, `${a} requests`);
  await page.evaluate(() => { for (const t of ['touchstart', 'touchmove', 'touchend']) dispatchEvent(Object.assign(new Event(t), { touches: [] })); });
  await page.waitForTimeout(4000);
  check('and a touch that is not a scroll asks for nothing', (await read(page)).asked === a);
  await page.mouse.move(200, 500); await page.mouse.wheel(0, 300); await page.waitForTimeout(20000);
  const b = (await read(page)).asked - a;
  check('a scroll starts it again, within the same limit', b <= most + 2 && (o.pattern === 'none' || b > 0), `${b} requests`);
  await ctx.close();
}
if (!only || only === 'seen') {
  const post = (page, i) => page.evaluate((i) => { const a = document.querySelector(`article[data-i="${i}"]`); if (!a) return null;
    const r = a.getBoundingClientRect(), height = Math.min(r.height, a.parentElement.getBoundingClientRect().height), h = a.querySelector('[data-igapp-head]');
    // seen: visible, and the whole of it inside the post's own box
    const shows = (q) => { const e = a.querySelector(q), b = e.getBoundingClientRect(); return getComputedStyle(e).visibility === 'visible' && b.height > 1 && b.top >= r.top - 1 && b.bottom <= r.top + height + 1; };
    return { top: Math.round(r.top), height: Math.round(height), row: a.hasAttribute('data-igapp-row'), name: shows('.who a'), face: shows('.ava img'), more: shows('.more'), ink: getComputedStyle(a.querySelector('.who a')).color, age: h && getComputedStyle(h, '::after').content, picture: getComputedStyle(a.querySelector('.pic')).visibility }; }, i);
  { const { page, ctx } = await open({ pattern: 'half', wait: 120, total: 60, seen: 20, seenAll: true });
    await page.waitForSelector('[data-igapp-row]'); await page.waitForFunction(() => document.querySelectorAll('[data-igx-fold]').length > 2); await rest(page);
    const a = await post(page, 0), b = await post(page, 1);
    check('a seen post is a row of its own with its name, nothing else of it', a.row && a.height === 44 && a.name && a.face && !a.more && /3h/.test(a.age) && a.picture === 'hidden', JSON.stringify(a));
    const o = await post(page, 8);
    check('so is a tall video whose name lies over the picture, its name dark on the page', o.row && o.height === 44 && o.name && o.face && o.picture === 'hidden' && o.ink === 'rgb(0, 0, 0)' && o.age === a.age, JSON.stringify(o));
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    check('a hidden post seen before gets no row and no name', !b.row && b.height === 1 && !b.name, JSON.stringify(b));
    await page.waitForFunction(() => globalThis.__told, null, { timeout: 12000 }); const told = await page.evaluate(() => globalThis.__told);
    check('it tells what it did, in numbers only', Object.values(told).every((v) => typeof v === 'number') && told.on === 1 && told.list === 1 && told.kept === 20 && told.row > 1 && told.row === told.old && told.fold > 1 && !told.nohead && !told.noid, JSON.stringify(told));
    const was = await post(page, 4); await page.mouse.click(120, was.top + 20); await rest(page); const now = await post(page, 4), over = await post(page, 2);
    check('a tap opens it in its place', !now.row && now.top === was.top && now.height > 400 && now.picture === 'visible' && over.top === (await post(page, 0)).top + 45 && page.url().endsWith('variant=following'), JSON.stringify([was, now, over]));
    for (let n = 0; n < 6; n++) { await page.mouse.wheel(0, 700); await rest(page); } for (let n = 0; n < 8; n++) { await page.mouse.wheel(0, -700); await rest(page); }
    check('and it stays open', (await post(page, 4)).height > 400);
    for (const [event, off] of [['igs-off', '1'], ['igs-on', '0']]) {
      await page.evaluate(([e, v]) => { localStorage.setItem('test-off', v); setTimeout(() => document.dispatchEvent(new Event(e))); }, [event, off]);
      await page.waitForEvent('load'); await page.waitForTimeout(600); await rest(page);
      check(`${event}: the feed is loaded again that way`, await page.evaluate(() => !!document.querySelector('[data-igapp-row]')) === (off === '0'));
    }
    await ctx.close(); }
  { const { page, ctx } = await open({ pattern: 'half', wait: 120, total: 60 });
    await until(page, (s) => s.shownPx > 500); await page.waitForTimeout(1600);
    const ids = () => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('igapp.seen.v1') || '{}')).sort());
    const first = await ids(); check('a post on screen for a second is noted, a hidden one never', first.includes('VFEED0x') && first.every((k) => +k.match(/\d+/)[0] % 2 === 0), first.join());
    for (let n = 0; n < 3; n++) { await page.mouse.wheel(0, 700); await page.waitForTimeout(1500); } for (let n = 0; n < 5; n++) { await page.mouse.wheel(0, -700); await rest(page); }
    check('it stays open for the visit', !(await post(page, 0)).row && (await post(page, 0)).height > 400);
    await page.goto('https://www.instagram.com/?variant=following&again'); await rest(page); check('opened again within ten minutes: the same visit', !(await post(page, 0)).row);
    await page.reload(); await page.waitForSelector('[data-igapp-row]'); await rest(page); check('after a fresh load it is a row', (await post(page, 0)).row);
    for (const path of ['someone/', '?variant=favorites', 'p/ABCDE1/', 'someone/saved/']) { await page.goto('https://www.instagram.com/' + path); await rest(page); check('no rows on /' + path, await page.evaluate(() => !document.querySelector('[data-igapp-row]') && !!document.querySelector('article'))); }
    await page.evaluate(() => localStorage.setItem('test-off', '1')); await page.goto('https://www.instagram.com/?variant=following'); await page.reload(); await rest(page); check('switched off in the menu: no rows', await page.evaluate(() => !document.querySelector('[data-igapp-row]')));
    await ctx.close(); }
}
if (!only) {
  // No way to reach the list: nothing is folded, the feed is as it was.
  const { page, ctx } = await open({ pattern: 'half', wait: 120, total: 60, noList: true });
  await page.waitForFunction(() => document.querySelector('article.flag[data-igx]'));
  await page.waitForTimeout(700);
  check('without the list nothing is folded', await page.evaluate(() => !document.querySelector('[data-igx-fold], [data-igapp-fold], #igapp-wait')));
  await ctx.close();
  // A folded post the filter is slow to hide again (a busy phone, after Back) stays folded: nothing moves.
  { const { page, ctx } = await open({ pattern: 'half', wait: 120, total: 60 });
    await page.waitForFunction(() => document.querySelectorAll('[data-igx-fold]').length > 2); const a = await rest(page);
    const least = await page.evaluate(() => new Promise((ok) => { const t = Date.now(), all = [...document.querySelectorAll('[data-igx-fold]')]; let n = all.length;
      const go = () => { for (const p of all) p.removeAttribute('data-igx'); n = Math.min(n, all.filter((p) => p.hasAttribute('data-igx-fold')).length); if (Date.now() - t < 4000) requestAnimationFrame(go); else { for (const p of all) p.setAttribute('data-igx', ''); ok([n, all.length]); } }; go(); }));
    const b = await rest(page);
    check('a folded post the filter is slow to hide again stays folded', least[0] === least[1] && a.shown.every((i) => Math.abs(a.tops[i] - b.tops[i]) <= 1), JSON.stringify([least, a.tops, b.tops]));
    await ctx.close(); }
  // While the next posts are on their way and the screen is empty, it looks like loading.
  const s = await open({ pattern: 'top20', wait: 2500, total: 60 });
  const w = await until(s.page, (x) => x.wheel || x.shownPx > 0);
  check('an empty screen shows a loading wheel while more comes', w.wheel && w.shownPx === 0, JSON.stringify(w));
  const x = await until(s.page, (y) => y.shownPx > 500 && !y.wheel, 20000);
  check('and the wheel goes when posts are there', x.shownPx > 500 && !x.wheel);
  await s.ctx.close();
}
await browser.close();
console.log(failed ? `${failed} failed` : `${engine}: all passed`);
process.exit(failed ? 1 : 0);
