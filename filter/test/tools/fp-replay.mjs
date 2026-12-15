// False-positive replay: real pages through the guard on every page (web-guard.js) with the real judges
// (classifier.html: nsfwjs and TinyCLIP), to see what it hides and why.
//   node filter/test/tools/fp-replay.mjs <out folder> <urls.json>  [PLATFORM=laptop|iphone]
// urls.json: an array of addresses. For every page: what the guard hid (pictures, CSS pictures, canvases, videos, text
// blocks, the whole page), each with its reason and the judges' scores; the hidden pictures themselves are saved in
// <out>/pics (to look at; keep <out> in a private folder, never in a repo) and <out>/results.json lists everything.
// PLATFORM=laptop runs the guard as the laptop extension does (the signed config's features, filter-features.js);
// iphone (the default) as the Browser does (everything on).
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', '..', 'shared');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const pw = require('playwright');
const [out, list] = process.argv.slice(2);
if (!out || !list) { console.error('usage: node fp-replay.mjs <out folder> <urls.json>'); process.exit(2); }
const PLATFORM = process.env.PLATFORM || 'iphone';
const urls = JSON.parse(fs.readFileSync(list, 'utf8'));
fs.mkdirSync(path.join(out, 'pics'), { recursive: true });
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', wasm: 'application/wasm', onnx: 'application/octet-stream' };

const judgeBrowser = await pw.chromium.launch();
const judge = await judgeBrowser.newPage();
await judge.route('https://classifier.test/**', (r) => {
  const f = path.join(shared, decodeURIComponent(new URL(r.request().url()).pathname).replace(/^\/+/, ''));
  if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
  r.fulfill({ contentType: types[f.split('.').pop()] || 'application/octet-stream', body: fs.readFileSync(f) });
});
await judge.goto('https://classifier.test/classifier.html');
await judge.waitForFunction(() => globalThis.IGClassifier, null, { timeout: 120000 });
let busy = Promise.resolve();
const classify = (payload) => (busy = busy.then(() => judge.evaluate(async ({ b64, mime, data }) => {
  try {
    let src = data;
    if (!src) {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
      if (bmp.width < 48 && bmp.height < 48) return { _ok: 'icon' };
      const k = Math.min(1, 448 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      src = c.toDataURL('image/jpeg', 0.85);
    }
    return await IGClassifier.classify(src);
  } catch (e) { return { _error: 'unreadable' }; }
}, payload)));

const pre = [];
if (PLATFORM === 'laptop') {
  // The laptop's page side as the extension loads it: features from the signed default config.
  const cfg = JSON.parse(fs.readFileSync(path.join(shared, '..', 'config', 'filter-config.json'), 'utf8'));
  pre.push({ path: path.join(shared, 'filter-features.js') });
  pre.push({ content: `(() => { const FF = globalThis.FilterFeatures, cfg = ${JSON.stringify(cfg)}; const feats = FF.effective(cfg, cfg);
    globalThis.FilterFeature = (n, href) => { let h = location.hostname, p = location.pathname; if (href) { try { const u = new URL(href, location.href); h = u.hostname; p = u.pathname; } catch {} } return FF.onFor(feats[n], h.toLowerCase(), p); }; })();` });
}
const browser = await pw.chromium.launch();
// START=<n> carries on an earlier run in the same folder from page n.
const START = Number(process.env.START || 1);
const results = START > 1 && fs.existsSync(path.join(out, 'results.json')) ? JSON.parse(fs.readFileSync(path.join(out, 'results.json'), 'utf8')).filter((r) => r.n < START) : [];
const saved = new Map(); // url -> file
let n = 0;
for (const url of urls) {
  n++;
  if (n < START) continue;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' });
  const scores = new Map(), bodies = new Map();
  await ctx.exposeBinding('__judgeWeb', async (_, u) => {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0', Accept: 'image/*' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) return { _error: 'unreadable' };
      const type = r.headers.get('content-type') || 'image/jpeg';
      if (/svg/i.test(type)) return { _ok: 'svg' };
      const buf = Buffer.from(await r.arrayBuffer());
      const s = await classify({ b64: buf.toString('base64'), mime: type });
      if (s && !s._error && !s._ok) { scores.set(u, s); bodies.set(u, [buf, type]); }
      return s;
    } catch { return { _error: 'unreadable' }; }
  });
  await ctx.exposeBinding('__judgeData', async (_, d) => { const s = await classify({ data: d }); const k = 'data:' + crypto.createHash('sha1').update(d).digest('hex').slice(0, 12); if (s && !s._error) { scores.set(k, s); bodies.set(k, [Buffer.from(d.split(',')[1] || '', 'base64'), 'image/jpeg']); } return s; });
  for (const p of pre) await ctx.addInitScript(p);
  for (const f of ['filter-config.js', 'rules.js']) await ctx.addInitScript({ path: path.join(shared, f) });
  await ctx.addInitScript({ content: `globalThis.IGFilterBridge = { stats: {}, stat(n) { this.stats[n] = (this.stats[n] || 0) + 1; }, warm() {}, width: () => Promise.resolve(2),
    classifyWeb: (u) => globalThis.__judgeWeb(u), classifyUrl: (u) => globalThis.__judgeWeb(u), classifyData: (d) => globalThis.__judgeData(d), blockPage(w) { globalThis.__blocked = w; } };` });
  await ctx.addInitScript({ path: path.join(shared, 'web-guard-page.js') });
  await ctx.addInitScript({ path: path.join(shared, 'web-guard.js') });
  const page = await ctx.newPage();
  const rec = { url, n };
  const giveUp = setTimeout(() => { rec.error = 'gave up after 90 s'; ctx.close().catch(() => {}); }, 90000); // a page that never settles
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    // down the page and back, so lazy pictures load
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 900); await page.waitForTimeout(700); }
    await page.waitForTimeout(6000);
    Object.assign(rec, await page.evaluate(() => {
      const srcOf = (e) => e.currentSrc || e.src || e.getAttribute('poster') || (getComputedStyle(e).backgroundImage.match(/url\("?([^")]+)/) || [])[1] || '';
      const gone = [...document.querySelectorAll('[data-wg-gone]')].map((e) => { const r = e.getBoundingClientRect(); return { tag: e.tagName, why: e.getAttribute('data-wg-gone'), src: srcOf(e), w: Math.round(r.width), h: Math.round(r.height), alt: (e.getAttribute('alt') || '').slice(0, 120) }; });
      const text = [...document.querySelectorAll('[data-wg-text]')].map((e) => (e.textContent || '').trim().slice(0, 160));
      const waiting = [...document.querySelectorAll('img:not([data-wg-ok]):not([data-wg-gone])')].filter((e) => e.complete && e.naturalWidth >= 48).length;
      return { title: document.title.slice(0, 120), guard: globalThis.__webGuard ? { ...globalThis.__webGuard } : null, blocked: globalThis.__blocked || null, gone, text, waiting, stats: globalThis.IGFilterBridge.stats };
    }));
  } catch (e) { rec.error = rec.error || String(e.message || e).slice(0, 160); }
  clearTimeout(giveUp);
  rec.judged = scores.size;
  for (const g of rec.gone || []) {
    const s = scores.get(g.src);
    if (s) g.scores = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
    const b = bodies.get(g.src);
    if (b && !saved.has(g.src)) { const f = `${String(n).padStart(3, '0')}-${saved.size}.${/png/.test(b[1]) ? 'png' : /webp/.test(b[1]) ? 'webp' : /gif/.test(b[1]) ? 'gif' : 'jpg'}`; fs.writeFileSync(path.join(out, 'pics', f), b[0]); saved.set(g.src, f); }
    g.file = saved.get(g.src) || null;
  }
  // every judged picture's scores, for re-reading the verdicts at other lines without fetching again
  rec.all = [...scores].map(([u, s]) => ({ u: u.slice(0, 300), s: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round(v * 1000) / 1000])) }));
  results.push(rec);
  process.stderr.write(`${n}/${urls.length} ${rec.error ? 'error' : (rec.gone || []).length + ' gone, ' + rec.judged + ' judged'}\n`);
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1));
  await ctx.close().catch(() => {});
}
await browser.close(); await judgeBrowser.close();
