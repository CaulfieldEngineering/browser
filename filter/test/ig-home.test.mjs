// Local navigation fixtures: no requests reach Instagram.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.USERPROFILE || process.env.HOME}/Documents/GitHub/blocks/package.json`);
const engine = process.env.ENGINE || 'chromium';
const browser = await require('playwright')[engine].launch();
const source = name => fs.readFileSync(new URL(`../shared/${name}`, import.meta.url), 'utf8');
const context = await browser.newContext();
await context.route('**/*', r => r.request().isNavigationRequest()
  ? r.fulfill({ contentType: 'text/html', body: '<!doctype html><style>body{margin:0}nav{position:fixed;top:0}main{height:6000px}</style><nav><a id="home" href="/">Home</a><a id="variant" href="/?variant=home">Logo</a><a id="following" href="/?variant=following">Following</a></nav><main>Feed</main>' })
  : r.abort());
await context.addInitScript([source('filter-config.js'), 'window.IGFilterBridge={stat(){},diag(){}};', source('ig-core.js'), source('ig-tidy.js')].join('\n;\n'));
try {
  const page = await context.newPage();
  let loads = 0;
  page.on('load', () => loads++);
  await page.goto('https://www.instagram.com/?variant=following');
  await page.waitForFunction(() => document.documentElement.getAttribute('data-igt-settled') === '/?variant=following');
  await page.evaluate(() => { scrollTo(0, 1200); window.keptDocument = true; });
  for (const id of ['home', 'variant', 'following']) {
    const before = loads;
    await page.locator('#' + id).click();
    await page.waitForTimeout(350); // spans the address watcher; an unwanted load must be observable
    assert.equal(loads - before, 0, `${id}: zero document loads`);
    assert.equal(await page.evaluate(() => scrollY), 1200, `${id}: scroll kept`);
    assert.equal(await page.evaluate(() => window.keptDocument), true, `${id}: same document`);
  }
  for (const route of ['/user1/', '/direct/inbox/', '/?variant=favorites']) {
    await page.goto('https://www.instagram.com' + route);
    const before = loads;
    await Promise.all([page.waitForURL('https://www.instagram.com/?variant=following'), page.locator('#home').click()]);
    await page.waitForLoadState('load');
    assert.equal(loads - before, 1, `${route}: routes to Following once`);
  }
  console.log(`${engine}: 12 navigation checks passed; Home keeps scroll 1200 with 0 loads`);
} finally { await browser.close(); }
