// Offline composer transitions. Every request is fulfilled locally; no send or publish action is present.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const engine = process.env.ENGINE || 'chromium';
const browser = await require('playwright')[engine].launch();
const source = name => fs.readFileSync(new URL(`../shared/${name}`, import.meta.url), 'utf8');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const scripts = ['filter-config.js', 'rules.js', 'ig-core.js', 'ig-filter.js', 'ig-tidy.js'].map(source);
scripts.splice(2, 0, `window.judged=[];window.IGFilterBridge={stat(){},warm(){},width:async()=>2,byHand:async()=>[],classifyUrl:async(url)=>{judged.push(url);return {Porn:.95,Sexy:0,Hentai:0,Neutral:0,Revealing:.95}}};`);
const caption = 'A caption with bikini as a test word';
function fixture(kind) {
  const dm = kind === 'dm-photo', dialog = kind === 'caption';
  const title = dm ? 'Message attachment' : kind === 'story' ? 'Create story' : 'Create new post';
  return `<!doctype html><meta name="viewport" content="width=device-width"><style>
    :root{color-scheme:light dark}body{margin:0;padding:16px;font:16px system-ui}main{max-width:620px;margin:auto}
    h1{font-size:20px;font-weight:500}img{display:block;width:250px;height:250px;background:#809b8d;object-fit:contain}
    textarea{display:block;width:90%;height:80px;margin:12px 0}button{min-height:44px;margin-right:8px}input{max-width:100%}
    article{margin-bottom:16px}#incoming{width:160px;height:160px}#preview-area{margin:16px 0}
    </style><main>${dm ? '<article id="message"><p>Earlier message</p><img id="incoming" src="https://s.cdninstagram.com/incoming.jpg"></article>' : ''}
    <${dm ? 'form' : 'section'} id="composer" ${dialog ? 'role="dialog" aria-label="Create new post"' : ''}>
      <h1>${title}</h1><input id="gallery" type="file" accept="image/*"><div id="preview-area"></div><div id="fields"></div><div id="actions"></div>
    </${dm ? 'form' : 'section'}></main><script>
    let selected, text = '', stage = 'gallery';
    const area = document.getElementById('preview-area'), fields = document.getElementById('fields'), actions = document.getElementById('actions');
    function show() {
      document.getElementById('composer').dataset.stage = stage;
      area.replaceChildren(); fields.replaceChildren(); actions.replaceChildren();
      if (!selected) return;
      const img = new Image(); img.id = 'preview'; img.alt = 'Selected photo'; img.src = selected; area.append(img);
      if (stage === 'caption' || ${dm}) {
        const input = document.createElement('textarea'); input.id = 'caption'; input.setAttribute('aria-label', ${dm ? "'Message'" : "'Caption'"}); input.value = text;
        input.oninput = () => { text = input.value; }; fields.append(input);
      }
      const button = document.createElement('button'); button.type = 'button';
      button.id = stage === 'caption' ? 'back' : 'next'; button.textContent = stage === 'caption' ? 'Back' : 'Next';
      button.onclick = () => { stage = stage === 'caption' ? 'preview' : 'caption'; show(); }; actions.append(button);
    }
    gallery.onchange = () => { if (selected) URL.revokeObjectURL(selected); selected = URL.createObjectURL(gallery.files[0]); stage = 'preview'; show(); };
    document.getElementById('composer').addEventListener('submit', e => e.preventDefault());
    show();
    </script>`;
}
let checks = 0;
try {
  for (const width of [390, 1280]) for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme });
    await context.addInitScript(scripts.join('\n;\n'));
    await context.route('**/*', r => r.request().resourceType() === 'image' ? r.fulfill({ contentType: 'image/png', body: png }) : r.abort());
    const page = await context.newPage();
    for (const [name, route] of [['post', '/create/select/'], ['caption', '/?variant=following'], ['story', '/create/story/'], ['dm-photo', '/direct/t/123/']]) {
      await page.route('https://www.instagram.com/**', r => r.fulfill({ contentType: 'text/html', body: fixture(name) }));
      await page.goto('https://www.instagram.com' + route);
      assert.equal(await page.locator('#preview').count(), 0, 'no preview before choosing a file');
      await page.locator('#gallery').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: png });
      await page.waitForFunction(() => document.getElementById('preview')?.naturalWidth > 0);
      assert.match(await page.locator('#preview').getAttribute('src'), /^blob:/);
      await page.locator('#next').click();
      assert.equal(await page.locator('#composer').getAttribute('data-stage'), 'caption');
      await page.locator('#caption').fill(caption);
      await page.locator('#back').click();
      assert.equal(await page.locator('#composer').getAttribute('data-stage'), 'preview');
      await page.locator('#next').click();
      await page.waitForTimeout(1600); // includes the delayed text scan and recreated-preview mutations
      const state = await page.evaluate(() => {
        const preview = document.getElementById('preview');
        return { files: gallery.files.length, caption: document.getElementById('caption').value,
          visible: getComputedStyle(preview).visibility, untouched: !preview.closest('[data-igx],[data-igf-hold],[data-igf-gone],[data-igt]'),
          localJudged: judged.some(url => /^(blob:|data:)/.test(url)) };
      });
      assert.deepEqual(state, { files: 1, caption, visible: 'visible', untouched: true, localJudged: false }, `${name} ${width} ${colorScheme}`);
      if (name === 'dm-photo') {
        await page.waitForFunction(() => judged.some(url => url.includes('incoming.jpg')));
        assert.equal(await page.locator('#incoming').evaluate(el => !!el.closest('[data-igx],[data-igf-gone]') || getComputedStyle(el).visibility === 'hidden'), true, 'incoming message media is still filtered');
      }
      checks++;
      if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png` }); }
      await page.unroute('https://www.instagram.com/**');
    }
    await context.close();
  }
  console.log(`${engine}: ${checks} gallery-to-preview, caption and back/next flows passed; inline DM media remains filtered`);
} finally { await browser.close(); }
