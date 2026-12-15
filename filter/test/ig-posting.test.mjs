// Posting controls on offline shapes. Nothing is uploaded, sent or published.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const engine = process.env.ENGINE || 'chromium';
const browser = await require('playwright')[engine].launch();
const source = name => fs.readFileSync(new URL(`../shared/${name}`, import.meta.url), 'utf8');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const scripts = ['filter-config.js', 'rules.js', 'ig-core.js', 'ig-filter.js', 'ig-tidy.js'].map(source);
scripts.splice(2, 0, `window.IGFilterBridge={stat(){},warm(){},width:async()=>2,byHand:async()=>[],classifyUrl:async()=>({Porn:.95,Sexy:0,Hentai:0,Revealing:.95})};`);
let checks = 0;
try {
  for (const width of [390, 1280]) for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme });
    await context.addInitScript(scripts.join('\n;\n'));
    await context.route('**/*', r => r.request().resourceType() === 'image' ? r.fulfill({ contentType: 'image/png', body: png }) : r.abort());
    const page = await context.newPage();
    for (const [name, route, dialog] of [['post', '/create/select/', false], ['caption', '/?variant=following', true], ['story', '/create/story/', false], ['dm-photo', '/direct/t/123/', true]]) {
      const preview = `<input id="gallery" type="file" accept="image/*"><img id="preview" alt="Preview" src="https://s.cdninstagram.com/flag-preview.jpg" width="250" height="250"><textarea id="caption" aria-label="Caption"></textarea><button id="next" onclick="this.dataset.used='yes'">Next</button><button id="back" onclick="this.dataset.used='yes'">Back</button>`;
      const html = `<!doctype html><meta name="viewport" content="width=device-width"><style>:root{color-scheme:light dark}body{margin:0;padding:16px;font:16px system-ui}img,textarea{display:block;max-width:100%}textarea{height:80px}button{min-height:44px;margin-right:8px}</style><main>${dialog ? '<div role="dialog" aria-label="Create new post">' : ''}${preview}${dialog ? '</div>' : ''}</main>`;
      await page.route('https://www.instagram.com/**', r => r.fulfill({ contentType: 'text/html', body: html }));
      await page.goto('https://www.instagram.com' + route);
      await page.locator('#gallery').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: png });
      await page.locator('#caption').fill('A caption with bikini as a test word');
      await page.locator('#next').click();
      await page.locator('#back').click();
      await page.waitForTimeout(400);
      const state = await page.evaluate(() => ({ files: gallery.files.length, caption: caption.value, next: next.dataset.used, back: back.dataset.used,
        visible: getComputedStyle(preview).visibility, untouched: !preview.closest('[data-igx],[data-igf-hold],[data-igf-gone],[data-igt]') }));
      assert.deepEqual(state, { files: 1, caption: 'A caption with bikini as a test word', next: 'yes', back: 'yes', visible: 'visible', untouched: true }, `${name} ${width} ${colorScheme}`);
      checks++;
      if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png` }); }
      await page.unroute('https://www.instagram.com/**');
    }
    await context.close();
  }
  console.log(`${engine}: ${checks} posting fixture flows passed`);
} finally { await browser.close(); }
