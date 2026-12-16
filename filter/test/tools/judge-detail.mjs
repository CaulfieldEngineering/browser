// What each judge says about each picture in a folder, in detail: nsfwjs on the centre crop, the revealing-clothing
// share, the no-person share (Scene) and the classifier's final scores, plus the picture's shape and colours (how
// many distinct colours, how much of it is flat), for finding why a fine picture was flagged.
//   node filter/test/tools/judge-detail.mjs <folder> > detail.json
// Numbers only; the pictures stay where they are.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(here, '..', '..', 'shared');
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const pw = require('playwright');
const [dir] = process.argv.slice(2);
const files = fs.readdirSync(dir).filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f)).sort();
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', wasm: 'application/wasm', onnx: 'application/octet-stream' };
const browser = await pw.chromium.launch();
const page = await browser.newPage();
await page.route('https://classifier.test/**', (r) => {
  const rel = decodeURIComponent(new URL(r.request().url()).pathname).replace(/^\/+/, '');
  const f = rel.startsWith('eval/') ? path.join(dir, path.basename(rel)) : path.join(shared, rel);
  if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
  r.fulfill({ contentType: types[f.split('.').pop().toLowerCase()] || 'image/jpeg', body: fs.readFileSync(f) });
});
await page.goto('https://classifier.test/classifier.html');
await page.waitForFunction(() => globalThis.IGClassifier, null, { timeout: 120000 });
const out = [];
for (const file of files) {
  const r = await page.evaluate(async (name) => {
    try {
      const blob = await (await fetch('/eval/' + encodeURIComponent(name))).blob();
      const bmp = await createImageBitmap(blob);
      const k = Math.min(1, 448 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', 0.85);
      const final = await IGClassifier.classify(data);
      const img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = data; });
      await IGClip.revealing(img);
      const scene = IGClip.sceneOf(img);
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const hist = new Map(); let sat = 0;
      for (let i = 0; i < px.length; i += 4) { const q = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4); hist.set(q, (hist.get(q) || 0) + 1); const mx = Math.max(px[i], px[i + 1], px[i + 2]), mn = Math.min(px[i], px[i + 1], px[i + 2]); if (mx - mn > 40) sat++; }
      const n = px.length / 4, top = [...hist.values()].sort((a, b) => b - a);
      const top8 = top.slice(0, 8).reduce((a, b) => a + b, 0) / n;
      return { w: bmp.width, h: bmp.height, final, scene, flat: IGClassifier.flatness(img), colours: hist.size, top8: Math.round(top8 * 1000) / 1000, colourful: Math.round(sat / n * 1000) / 1000 };
    } catch (e) { return { error: String(e) }; }
  }, file);
  out.push({ file, ...r });
  process.stderr.write('.');
}
await browser.close();
console.log(JSON.stringify(out, null, 1));
