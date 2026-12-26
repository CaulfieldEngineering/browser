// Local navigation fixtures: no requests reach Instagram.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(process.env.PLAYWRIGHT_FROM || new URL('../../.build/playwright/package.json', import.meta.url));
const engine = process.env.ENGINE || 'chromium';
const browser = await require('playwright')[engine].launch();
const source = name => fs.readFileSync(new URL(`../shared/${name}`, import.meta.url), 'utf8');
const context = await browser.newContext();
await context.route('**/*', r => r.request().isNavigationRequest()
  ? r.fulfill({ contentType: 'text/html', body: '<!doctype html><style>body{margin:0}nav{position:fixed;top:0}main{height:6000px}</style><nav><a id="home" href="/">Home</a><a id="variant" href="/?variant=home">Logo</a><a id="following" href="/?variant=following">Following</a><a id="notif" href="#" role="link">Notifications</a><a id="search" href="#" role="link">Search</a><a id="create" href="#" role="link">New post</a></nav><main>Feed</main><script>window.panels=[];document.addEventListener("click",e=>{const a=e.target.closest("a[href=\'#\']");if(a){e.preventDefault();window.panels.push(a.id);}});</script>' })
  : r.abort());
await context.addInitScript([source('filter-config.js'), 'window.IGFilterBridge={stat(){},diag(){}};', fs.readFileSync(new URL('../../ios/Instagram/ig-app.js', import.meta.url), 'utf8'), source('ig-core.js'), source('ig-tidy.js')].join('\n;\n'));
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
    assert.equal(loads - before, 0, `${id}: part way down loads nothing`);
    assert.equal(await page.evaluate(() => scrollY), 0, `${id}: goes to the top`);
    assert.equal(await page.evaluate(() => window.keptDocument), true, `${id}: same document`);
    // At the top the same tap asks for new posts: one load of the same page.
    await Promise.all([page.waitForEvent('load'), page.locator('#' + id).click()]);
    await page.waitForTimeout(350);
    assert.equal(loads - before, 1, `${id}: at the top asks for new posts, once`);
    assert.equal(page.url(), 'https://www.instagram.com/?variant=following', `${id}: still the Following feed`);
    assert.equal(await page.evaluate(() => window.keptDocument), undefined, `${id}: a new document`);
    await page.evaluate(() => { scrollTo(0, 1200); window.keptDocument = true; });
  }
  // Notifications, Search and Create are <a href="#"> that open a panel (Joe, 2026-12-16: Notifications did nothing
  // from the home page): on the Following feed their clicks reach Instagram, with no load and the place kept.
  for (const id of ['notif', 'search', 'create']) {
    const before = loads;
    await page.locator('#' + id).click();
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate((id) => window.panels.filter(p => p === id).length, id), 1, `${id}: panel opens from the Following feed`);
    assert.equal(loads - before, 0, `${id}: zero document loads`);
    assert.equal(await page.evaluate(() => scrollY), 1200, `${id}: scroll kept`);
  }
  await page.goto('https://www.instagram.com/user1/');
  await page.locator('#notif').click();
  assert.deepEqual(await page.evaluate(() => window.panels), ['notif'], 'notif: panel opens from a profile');
  for (const route of ['/user1/', '/direct/inbox/', '/?variant=favorites']) {
    await page.goto('https://www.instagram.com' + route);
    const before = loads;
    await Promise.all([page.waitForURL('https://www.instagram.com/?variant=following'), page.locator('#home').click()]);
    await page.waitForLoadState('load');
    assert.equal(loads - before, 1, `${route}: routes to Following once`);
  }
  console.log(`${engine}: navigation checks passed; Home goes to the top, then asks for new posts`);
} finally { await browser.close(); }
