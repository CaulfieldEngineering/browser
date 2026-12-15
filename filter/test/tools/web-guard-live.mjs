// Ordinary live sites through the guard on every page (web-guard.js) with the real judges (classifier.html: nsfwjs and
// TinyCLIP), in WebKit at a phone's size, as the Browser runs it. Measures how long the pictures on the first screen
// take to show, with and without the guard, and saves a screenshot of each (to look at, never kept in the repo).
//   node filter/test/tools/web-guard-live.mjs <out folder> [url ...]
// One judge at a time here (the phone has two or three lanes); the mini PC is faster than a phone per picture.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', '..', 'shared');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const pw = require('playwright');
const [out = '.', ...urls] = process.argv.slice(2);
const SITES = urls.length ? urls : [
  'https://en.wikipedia.org/wiki/Distortion_(music)',
  'https://apnews.com/',
  'https://github.com/microsoft/vscode',
  'https://www.sweetwater.com/store/detail/BigMuffPi--electro-harmonix-big-muff-pi-fuzz-pedal',
];
fs.mkdirSync(out, { recursive: true });
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', wasm: 'application/wasm', onnx: 'application/octet-stream' };
const engine = pw[process.env.ENGINE || 'webkit'];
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
      const k = Math.min(1, 448 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      src = c.toDataURL('image/jpeg', 0.85);
    }
    return await IGClassifier.classify(src);
  } catch (e) { return { _error: 'unreadable' }; }
}, payload)));

const browser = await engine.launch();
const results = [];
for (const url of SITES) {
  for (const guarded of [false, true]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: process.env.ENGINE === 'chromium', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const counts = { asked: 0, flagged: 0 };
    if (guarded) {
      await ctx.exposeBinding('__judgeWeb', async (_, u) => {
        counts.asked++;
        try {
          const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone) AppleWebKit Safari', Accept: 'image/*' } });
          if (!r.ok) { process.stderr.write(`fetch ${r.status} ${u.slice(0, 120)}\n`); return { _error: 'unreadable' }; }
          if (/svg/i.test(r.headers.get('content-type') || '')) return { _ok: 'svg' }; // as the app answers
          const buf = Buffer.from(await r.arrayBuffer());
          const s = await classify({ b64: buf.toString('base64'), mime: r.headers.get('content-type') || 'image/jpeg' });
          if (s && s._error) process.stderr.write(`judge ${s._error} ${r.headers.get('content-type')} ${u.slice(0, 120)}\n`);
          return s;
        } catch (e) { process.stderr.write(`fetch-error ${e.message} ${u.slice(0, 120)}\n`); return { _error: 'unreadable' }; }
      });
      await ctx.exposeBinding('__judgeData', async (_, d) => { counts.asked++; return classify({ data: d }); });
      for (const f of ['filter-config.js', 'rules.js']) await ctx.addInitScript({ path: path.join(shared, f) });
      await ctx.addInitScript({ content: `globalThis.IGFilterBridge = { stats: {}, stat(n) { this.stats[n] = (this.stats[n] || 0) + 1; }, warm() {}, width: () => Promise.resolve(2),
        classifyWeb: (u) => globalThis.__judgeWeb(u), classifyUrl: (u) => globalThis.__judgeWeb(u), classifyData: (d) => globalThis.__judgeData(d), blockPage(w) { globalThis.__blocked = w; } };` });
      await ctx.addInitScript({ path: path.join(shared, 'web-guard-page.js') });
      await ctx.addInitScript({ path: path.join(shared, 'web-guard.js') });
    }
    const page = await ctx.newPage();
    const t0 = Date.now();
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); } catch (e) { results.push({ url, guarded, error: String(e).slice(0, 120) }); await ctx.close(); continue; }
    const tDom = Date.now() - t0;
    // the first screen's pictures (48 px or larger), shown or judged
    let settled = null;
    for (let i = 0; i < 240; i++) {
      const s = await page.evaluate((g) => {
        const imgs = [...document.querySelectorAll('img')].filter((e) => { const r = e.getBoundingClientRect(); return r.width >= 48 && r.height >= 48 && r.top < innerHeight && r.bottom > 0; });
        const done = imgs.filter((e) => e.complete && (!g || e.hasAttribute('data-wg-ok') || e.hasAttribute('data-wg-gone')));
        return { n: imgs.length, done: done.length };
      }, guarded).catch(() => ({ n: 0, done: 0 }));
      if (s.n > 0 && s.done === s.n) { settled = Date.now() - t0; break; }
      if (s.n === 0 && i > 20) { settled = Date.now() - t0; break; }
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(1500);
    const info = await page.evaluate(() => ({ title: document.title, g: globalThis.__webGuard ? { ...globalThis.__webGuard } : null, blocked: globalThis.__blocked || null, stats: globalThis.IGFilterBridge && globalThis.IGFilterBridge.stats })).catch(() => ({}));
    const shot = path.join(out, `${new URL(url).hostname}-${guarded ? 'guarded' : 'plain'}.png`);
    await page.screenshot({ path: shot }).catch(() => {});
    results.push({ url, guarded, domMs: tDom, firstScreenMs: settled, asked: counts.asked, ...info, shot });
    await ctx.close();
  }
}
await browser.close(); await judgeBrowser.close();
console.log(JSON.stringify(results, null, 1));
