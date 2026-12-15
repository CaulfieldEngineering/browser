import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const engine = process.env.ENGINE || 'chromium';
const browser = await require('playwright')[engine].launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
let drawn = [];
await context.exposeFunction('recordDraws', urls => drawn.push(...urls));
await context.addInitScript(`window.IGFilterBridge={drawn:urls=>window.recordDraws(urls)};\n` + fs.readFileSync(new URL('../shared/ig-draws.js', import.meta.url), 'utf8'));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
await context.route('**/*', r => r.request().resourceType() === 'image'
  ? r.fulfill({ contentType: 'image/png', body: png })
  : r.fulfill({ contentType: 'text/html', body: '<style>body{margin:0}img{width:200px;height:200px}[data-igf-hold]{visibility:hidden}</style><article><img id="a" src="https://s.cdninstagram.com/a.jpg"><img id="waiting" data-igf-hold src="https://s.cdninstagram.com/waiting.jpg"><img style="display:none" src="https://s.cdninstagram.com/hidden.jpg"></article>' }));
try {
  const page = await context.newPage();
  await page.goto('https://www.instagram.com/?variant=following');
  await page.waitForFunction(() => a.complete);
  await page.waitForTimeout(1100);
  assert.deepEqual(drawn.map(x => new URL(x).pathname), ['/a.jpg']);
  await page.evaluate(() => { document.body.style.backgroundColor = 'white'; dispatchEvent(new Event('scroll')); });
  await page.waitForTimeout(200);
  assert.equal(drawn.length, 1, 'sampling the same element is not another draw');
  await page.evaluate(() => { waiting.removeAttribute('data-igf-hold'); });
  await page.waitForTimeout(200);
  assert.equal(drawn.length, 2, 'counted only once the held picture shows');
  await page.evaluate(() => a.replaceWith(a.cloneNode()));
  await page.waitForTimeout(200);
  assert.equal(drawn.length, 3, 'a new element for the same picture is another draw');
  await page.reload();
  await page.waitForTimeout(1100);
  assert.equal(drawn.length, 4, 'a document reload counts the visible picture again');
  await page.evaluate(() => {
    const article = document.querySelector('article');
    article.innerHTML = '<div style="overflow:hidden;width:200px"><div style="display:flex;width:400px"><img style="flex:none" src="https://s.cdninstagram.com/slide1.jpg"><img style="flex:none" src="https://s.cdninstagram.com/clipped.jpg"></div></div>';
  });
  await page.waitForTimeout(1100);
  assert.equal(drawn.length, 5, 'a clipped carousel slide is not drawn');
  assert.equal(drawn.some(url => url.includes('clipped')), false);
  await page.evaluate(() => {
    document.querySelector('article').innerHTML = '<div style="position:relative;width:200px;height:200px"><img src="https://s.cdninstagram.com/covered.jpg"><div id="cover" style="position:absolute;inset:0;background:white"></div></div>';
  });
  await page.waitForTimeout(1100);
  assert.equal(drawn.length, 5, 'an opaque sibling covers the picture');
  await page.evaluate(() => { cover.style.background = 'transparent'; });
  await page.waitForTimeout(200);
  assert.equal(drawn.length, 6, 'a transparent tap target does not cover the picture');
  await page.evaluate(() => { document.querySelector('article').innerHTML = '<img style="pointer-events:none" src="https://s.cdninstagram.com/no-taps.jpg">'; });
  await page.waitForTimeout(1100);
  assert.equal(drawn.length, 7, 'a picture that ignores taps is still drawn');
  await page.goto('https://www.instagram.com/direct/t/123/');
  await page.waitForTimeout(1100);
  assert.equal(drawn.length, 7, 'messages are not feed counts');
  console.log(`${engine}: eleven visible-draw checks passed`);
} finally { await browser.close(); }
