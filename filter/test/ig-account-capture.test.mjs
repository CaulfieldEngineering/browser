// Synthetic user gestures, active-view timing and source-backed Recent rows. No real account data or network.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(process.env.PLAYWRIGHT_FROM || path.join(root, '.build/playwright/package.json'));
const browser = await require('playwright')[process.env.ENGINE || 'chromium'].launch();
const html = fs.readFileSync(path.join(root, 'filter/test/fixtures/instagram/recent-layout.html'), 'utf8');
const ctx = await browser.newContext({ viewport: { width: 390, height: 763 } });
await ctx.clock.install({ time: Date.parse('2026-12-19T12:00:00Z') });
await ctx.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: html }));
await ctx.addInitScript({ content: `
  globalThis.events = []; globalThis.feedRows = [];
  globalThis.webkit = { messageHandlers: { igf: { postMessage: async (m) => {
    if (m.op === 'recentFeed') return { searches: feedRows };
    if (m.op === 'account') events.push(m); return true;
  } } } };
` + ['filter-config.js', 'rules.js', 'ig-core.js', 'ig-tidy.js'].map((f) => fs.readFileSync(path.join(root, 'filter/shared', f), 'utf8')).join('\n;\n') });
const page = await ctx.newPage(); await page.goto('https://www.instagram.com/explore/search/');
await page.clock.runFor(1500);
await page.evaluate(() => {
  const el = document.createElement('div'); el.id = 'actions'; el.style.cssText = 'position:fixed;top:0;left:0;z-index:10;background:white';
  document.body.append(el);
  document.addEventListener('click', (e) => { const a = e.target.closest('#actions a'); if (a) { e.preventDefault(); history.pushState({}, '', a.getAttribute('href')); } });
});
async function link(href, text = 'Open') {
  await page.evaluate(({ href, text }) => { document.querySelector('#actions').replaceChildren(Object.assign(document.createElement('a'), { href, textContent: text })); }, { href, text });
}
async function click(href) { await link(href); await page.locator('#actions a').click(); await page.clock.runFor(1000); }
const events = () => page.evaluate(() => globalThis.events);
async function reset() { await page.evaluate(() => { events.length = 0; sessionStorage.clear(); history.pushState({}, '', '/?variant=following'); }); await page.clock.runFor(1000); }
try {
  assert.equal((await events()).length, 0, 'passive list and page load do not count');
  await page.evaluate(() => { document.querySelector('[data-row="0"] .detail').textContent = 'femdom fixture'; localStorage.setItem('igx-recent-24h', JSON.stringify({ 'u:account_0': { at: Date.now(), m: true } })); });
  await page.clock.runFor(1500);
  assert.equal(await page.locator('#igx-recent-pins [data-key="u:account_0"]').count(), 0, 'display text and old untyped marks cannot pin an account');
  await link('/account_alpha/'); await page.evaluate(() => document.querySelector('#actions a').click());
  await page.clock.runFor(35000);
  assert.equal((await events()).length, 0, 'synthetic click and automatic navigation do not start observation');
  await click('/Account.Alpha/');
  assert.equal((await events())[0].account, 'account.alpha');
  assert.equal((await events())[0].action, 'open');
  await click('/account_alpha/');
  assert.equal((await events()).filter((e) => e.action === 'open').length, 2, 'punctuation distinguishes handles');
  await page.clock.runFor(28000);
  assert.equal((await events()).filter((e) => e.action === 'review').length, 0, 'below thirty active seconds does not review');
  await page.clock.runFor(3000);
  assert.equal((await events()).filter((e) => e.action === 'review').length, 1, 'thirty active seconds requests review');
  assert.ok((await events()).every((e) => !('matched' in e)), 'engagement never sets a content verdict');
  await reset(); await click('/stories/story_account/123/');
  assert.equal((await events())[0].account, 'story_account', 'trusted story open is an account open');
  await reset(); await click('/tab_account/tagged/');
  assert.equal((await events())[0].account, 'tab_account', 'profile tab is an account open');
  await reset(); await click('/post_account/'); await click('/p/one/'); await page.clock.runFor(16000);
  assert.equal((await events()).filter((e) => e.action === 'review').length, 1, 'opened post reaches fifteen active seconds');
  await reset(); await click('/grid_account/');
  for (const id of ['one', 'two', 'three']) { await page.evaluate(() => history.pushState({}, '', '/grid_account/')); await click('/p/' + id + '/'); }
  assert.equal((await events()).filter((e) => e.action === 'review').length, 1, 'three deliberately opened grid posts request review');
  await reset(); await click('/background_account/');
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }));
  await page.clock.runFor(40000);
  assert.equal((await events()).filter((e) => e.action === 'review').length, 0, 'background time does not count');
  await page.evaluate(() => { delete document.visibilityState; });
  await page.clock.fastForward(360000);
  await page.clock.runFor(40000);
  assert.equal((await events()).filter((e) => e.action === 'review').length, 0, 'suspension and idle time do not count');
  await reset(); await link('https://instagram.com.example/account/');
  await page.evaluate(() => document.querySelector('#actions a').addEventListener('click', (e) => { e.preventDefault(); e.stopImmediatePropagation(); }));
  await page.locator('#actions a').click();
  assert.equal((await events()).length, 0, 'lookalike external host is not an account');
  await click('/direct/'); assert.equal((await events()).length, 0, 'reserved routes are not accounts');
  await page.evaluate(() => { document.querySelector('#actions').remove(); history.pushState({}, '', '/explore/search/'); feedRows = [{ query: '@feed_only', account: 'feed_only', at: new Date().toISOString(), matched: true }]; });
  await page.clock.runFor(31000);
  assert.equal(await page.locator('#igx-recent-pins [data-key="u:feed_only"]').count(), 1, 'feed-only account appears without a native Recent row');
  await page.evaluate(() => { feedRows[0].matched = false; }); await page.clock.runFor(31000);
  assert.equal(await page.locator('#igx-recent-pins [data-key="u:feed_only"]').count(), 1, 'unmatched local copy does not clear a known content verdict');
  await page.clock.fastForward(86400001); await page.clock.runFor(1500);
  assert.equal(await page.locator('#igx-recent-pins [data-key="u:feed_only"]').count(), 0, 'content pin expires at its own 24-hour timestamp');
  await page.evaluate(() => { feedRows = [{ query: '@account_8', account: 'account_8', at: new Date().toISOString(), matched: true }]; events.length = 0; }); await page.clock.runFor(31000);
  await page.locator('#igx-recent-pins a').click();
  assert.equal((await events()).filter((e) => e.action === 'open').length, 1, 'dock forwarding records one trusted open only');
  await page.evaluate(() => { makeRows(0); feedRows = []; localStorage.setItem('igx-recent-24h', JSON.stringify({ 'u:empty_account': { at: Date.now(), open: Date.now() } })); });
  await page.clock.runFor(31000);
  assert.equal(await page.locator('#igx-recent-added').count(), 1, 'empty native list has one stable source section');
  assert.equal(await page.locator('#igx-recent-added [data-key="u:empty_account"]').isVisible(), true);
  await page.evaluate(() => { feedRows = [{ query: '@empty_account', account: 'empty_account', at: new Date().toISOString(), matched: true }]; });
  await page.clock.runFor(31000);
  assert.equal(await page.locator('#igx-recent-added').count(), 1);
  assert.equal(await page.locator('#igx-recent-pins [data-key="u:empty_account"]').count(), 1, 'empty native list can pin a later account verdict');
  await page.evaluate(() => { document.querySelector('main').hidden = true; history.pushState({}, '', '/direct/'); }); await page.clock.runFor(1500);
  assert.equal(await page.locator('#igx-recent-pins').isVisible(), false, 'leaving a hidden Recent view closes the dock');
  console.log('Account capture, timing, identity, lifecycle and feed-only rows passed.');
} finally { await browser.close(); }
