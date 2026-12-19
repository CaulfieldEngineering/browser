// Neutral long-list fixture for CSS pin ordering at the mobile page's bottom navigation.
// ENGINE=webkit node filter/test/ig-recent-layout.test.mjs
// BASELINE=1 observes the deployed code's failure; screenshots go to ignored .build/recent-layout.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const require = createRequire(process.env.PLAYWRIGHT_FROM || path.join(root, '.build/playwright/package.json'));
const engine = process.env.ENGINE || 'chromium';
const browser = await require('playwright')[engine].launch();
const out = path.join(root, '.build/recent-layout'); fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(path.join(here, 'fixtures/instagram/recent-layout.html'), 'utf8');
const source = (file) => fs.readFileSync(path.join(root, 'filter/shared', file), 'utf8');
let failed = 0;
function check(name, ok, detail) { console.log(`${ok ? 'ok' : 'FAIL'} ${name}${!ok && detail ? ': ' + JSON.stringify(detail) : ''}`); if (!ok) failed++; }
const stamp = process.env.BASELINE ? 'before' : 'after';
for (const colorScheme of ['dark', 'light']) {
  // The 390 x 844 phone's content viewport, inside the 47 / 34 point native safe areas.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme });
  await ctx.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: html }));
  await ctx.addInitScript({ content: [source('filter-config.js'), source('rules.js'), source('ig-core.js'), `
    globalThis.__recent = [{ query: '@account_8', account: 'account_8', at: new Date().toISOString(), matched: true }];
    globalThis.webkit = { messageHandlers: { igf: { postMessage: async (m) => m.op === 'recentFeed' ? { searches: __recent } : true } } };
  `, source('ig-tidy.js')].join('\n;\n') });
  const page = await ctx.newPage(); await page.goto('https://www.instagram.com/explore/search/');
  await page.waitForSelector('[data-igx-pinlist]');
  // End route settling before emulating a user's scroll.
  await page.dispatchEvent('body', 'touchstart');
  const inspect = () => page.evaluate(() => {
    const nav = document.querySelector('nav').getBoundingClientRect();
    const home = document.getElementById('home').getBoundingClientRect();
    const hit = document.elementFromPoint(home.x + home.width / 2, home.y + home.height / 2);
    const rows = [...document.querySelectorAll('.recent-row')].filter((r) => getComputedStyle(r).display !== 'none').sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    const last = rows.at(-1).getBoundingClientRect();
    const pins = document.getElementById('igx-recent-pins'), pr = pins?.getBoundingClientRect();
    return { navHit: !!hit?.closest('nav'), hit: hit?.className, first: rows[0].dataset.row, lastBottom: last.bottom, navTop: nav.top, scrollY, rowHeights: rows.map((row) => row.getBoundingClientRect().height), pinned: [...(pins?.querySelectorAll('a') || [])].map((a) => a.dataset.key), pinTop: pr?.top, pinBottom: pr?.bottom, pinHeight: pr?.height, pinScrollHeight: pins?.scrollHeight };
  });
  await page.evaluate(() => scrollTo(0, 30));
  await page.screenshot({ path: path.join(out, `${stamp}-${engine}-${colorScheme}-middle.png`) });
  let state = await inspect();
  check(`${colorScheme}: Home remains on top and tappable while rows pass behind`, state.navHit, state);
  check(`${colorScheme}: marked row stays above navigation and ordinary rows retain order and height`, state.pinned.join() === 'u:account_8' && state.pinBottom === state.navTop && state.first === '0' && state.rowHeights.every((h) => h === 60), state);
  await page.evaluate(() => scrollTo(0, 99999));
  state = await inspect();
  check(`${colorScheme}: last ordinary row fully clears the pinned section at the scroll end`, state.lastBottom <= state.pinTop + 0.5 && state.navHit, state);
  await page.screenshot({ path: path.join(out, `${stamp}-${engine}-${colorScheme}-end.png`) });
  await page.evaluate(() => {
    globalThis.__recent = [8, 10, 12, 14, 16, 18].map((n) => ({ query: '@account_' + n, account: 'account_' + n, at: new Date(Date.now() - n * 1000).toISOString(), matched: true }));
  });
  await page.waitForFunction(() => document.querySelectorAll('#igx-recent-pins a').length === 6, null, { timeout: 35000 });
  state = await inspect();
  check(`${colorScheme}: many pins stay bounded with every link accessible by scrolling`, state.pinHeight === 96 && state.pinScrollHeight > state.pinHeight && state.pinned.length === 6, state);
  await page.locator('#igx-recent-pins a').last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(out, `${stamp}-${engine}-${colorScheme}-many.png`) });
  await page.setViewportSize({ width: 390, height: 400 });
  await page.waitForFunction(() => Math.abs(document.getElementById('igx-recent-pins').getBoundingClientRect().bottom - document.querySelector('nav').getBoundingClientRect().top) < 1);
  state = await inspect();
  check(`${colorScheme}: short viewport keeps navigation and pins apart`, state.navHit && state.pinBottom === state.navTop && state.pinHeight <= 96, state);
  await page.screenshot({ path: path.join(out, `${stamp}-${engine}-${colorScheme}-short.png`) });
  await ctx.close();
}
await browser.close();
console.log(`${failed} failed`); process.exitCode = failed ? 1 : 0;
